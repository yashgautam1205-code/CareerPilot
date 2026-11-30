import { getPrismaClient } from '../config/database.js';
import { AppError } from '../utils/app-error.js';
import { generateStructured } from './gemini.js';
import { buildStudentProfileContext } from './profile-context.js';
import { recordActivity, refreshAchievements } from './activity.service.js';
import { roadmapOutputSchema, type roadmapGenerateSchema } from '../schemas/roadmap.schema.js';
import type { z } from 'zod';

function database() {
  const client = getPrismaClient();
  if (!client) throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Database is not configured.');
  return client;
}

type GenerateInput = z.infer<typeof roadmapGenerateSchema>;

function mockTasks(input: GenerateInput) {
  const weeks = input.durationWeeks <= 12
    ? Array.from({ length: input.durationWeeks }, (_, index) => index + 1)
    : Array.from({ length: Math.min(input.durationWeeks, 12) }, (_, index) => Math.min(input.durationWeeks, index * 4 + 1));
  return {
    tasks: weeks.map((week, index) => ({
      week,
      title: `Week ${week} learning goal`,
      description: 'Study, practice and build to strengthen core skills.',
      type: (['LEARN', 'PRACTICE', 'BUILD', 'EVALUATE'] as const)[index % 4],
      skill: 'Core skill',
      isMilestone: index % 4 === 3 || index === 0,
    })),
  };
}

export async function generateRoadmap(userId: string, input: GenerateInput, signal?: AbortSignal) {
  const totalStartedAt = performance.now();
  const client = database();
  const contextStartedAt = performance.now();
  const contextPromise = buildStudentProfileContext(userId).catch((error: unknown) => {
    if (error instanceof AppError && error.code === 'PROFILE_NOT_FOUND') {
      return {
        summary: 'No saved student profile.',
        recordedSkills: [] as Array<{ id: string; name: string; proficiency: number }>,
        technicalInterests: [] as string[],
        careerInterests: [] as string[],
        learningGoals: [] as string[],
        targetCareer: null,
        experienceLevel: null,
        learningHoursPerWeek: null,
      };
    }
    throw error;
  });
  const [context, latestGap] = await Promise.all([
    contextPromise,
    client.skillGap.findFirst({
      where: { userId, careerTitle: { equals: input.careerTitle, mode: 'insensitive' } },
      orderBy: { createdAt: 'desc' },
      select: { gaps: true },
    }),
  ]);
  const contextLoadMs = performance.now() - contextStartedAt;
  const gapSummary = latestGap
    ? `Priority skill gaps: ${(latestGap.gaps as Array<{ skillName: string; priority: string }>).slice(0, 8).map((gap) => `${gap.skillName}(${gap.priority})`).join(', ')}`
    : 'No skill-gap analysis yet.';

  const directSkills = (input.skills ?? []).map((skill) => skill.trim()).filter(Boolean);
  const contextLines = [context.summary];
  if (directSkills.length) contextLines.push(`Current skills: ${directSkills.join(', ')}`);
  if (input.studyHoursPerWeek || context.learningHoursPerWeek) {
    contextLines.push(`Available study time: ${input.studyHoursPerWeek ?? context.learningHoursPerWeek} hours per week`);
  }
  const studentContext = contextLines.join('\n');

  const promptStartedAt = performance.now();
  const prompt = [
    `Create a personalised ${input.durationWeeks}-week roadmap towards ${input.careerTitle}.`,
    `Target role from the profile: ${context.targetCareer ?? input.careerTitle}.`,
    `Experience level: ${context.experienceLevel ?? 'not provided'}.`,
    input.studyHoursPerWeek || context.learningHoursPerWeek
      ? `The student can study ${input.studyHoursPerWeek ?? context.learningHoursPerWeek} hours per week; keep workload within that budget.`
      : 'Weekly study hours were not provided; keep the workload realistic and concise.',
    input.durationWeeks <= 12
      ? `Return exactly one actionable task for every week from 1 through ${input.durationWeeks}.`
      : `Return exactly one actionable task per four-week phase, with week numbers from 1 through ${input.durationWeeks}.`,
    'Include at least one milestone, keep dependencies progressive, and use only the supplied profile and matching career skill gaps.',
    'Do not claim completed skills or certifications. Each task needs a concrete action and a clear outcome; balance learning, practice and building. Keep titles short and descriptions to one concise sentence.',
    'Student context:',
    studentContext,
    gapSummary,
  ].filter(Boolean).join('\n');
  const promptConstructionMs = performance.now() - promptStartedAt;
  const stageTimings: Record<string, number> = {};

  let persistenceMs: number | null = null;
  let taskCount: number | null = null;
  try {
    const output = await generateStructured({
      task: 'roadmap-generation',
      system: 'You are a learning roadmap planner. Produce realistic, structured weekly tasks. Respond with JSON only.',
      prompt,
      schema: roadmapOutputSchema,
      mock: () => mockTasks(input),
      numPredict: Math.min(780, 180 + Math.min(input.durationWeeks, 12) * 50),
      timeoutMs: Math.min(
        240_000,
        150_000 + Math.ceil(input.durationWeeks / 4) * 15_000,
      ),
      signal,
      onTiming: (phase, durationMs) => { stageTimings[phase] = durationMs; },
    });
    taskCount = output.tasks.length;

    const taskKeys = output.tasks.map((task) => `${task.week}:${task.title.trim().toLowerCase()}`);
    if (
      output.tasks.some((task) => task.week > input.durationWeeks || task.title.trim().length < 8)
      || new Set(taskKeys).size !== taskKeys.length
      || output.tasks.length < Math.min(input.durationWeeks, 2)
      || (input.durationWeeks <= 12 && new Set(output.tasks.map((task) => task.week)).size !== input.durationWeeks)
      || !output.tasks.some((task) => task.isMilestone)
    ) {
      throw new AppError(502, 'AI_INVALID_RESPONSE', 'Gemini returned an incomplete or inconsistent roadmap. Please retry.');
    }

    const persistenceStartedAt = performance.now();
    const roadmap = await client.roadmap.create({
      data: {
        userId,
        careerTitle: input.careerTitle,
        durationWeeks: input.durationWeeks,
        tasks: {
          create: output.tasks.map((task, index) => ({
            week: task.week,
            title: task.title,
            description: task.description ?? null,
            type: task.type,
            skill: task.skill ?? null,
            isMilestone: task.isMilestone,
            order: index,
          })),
        },
      },
      include: { tasks: { orderBy: { order: 'asc' } } },
    });
    persistenceMs = performance.now() - persistenceStartedAt;
    return roadmap;
  } finally {
    console.info('[roadmap-generation] stage timings', {
      contextLoadMs: Math.round(contextLoadMs),
      promptConstructionMs: Math.round(promptConstructionMs),
      inferenceMs: stageTimings.inference == null ? null : Math.round(stageTimings.inference),
      jsonParsingMs: stageTimings['json-parse'] == null ? null : Math.round(stageTimings['json-parse']),
      validationMs: stageTimings.validation == null ? null : Math.round(stageTimings.validation),
      persistenceMs: persistenceMs == null ? null : Math.round(persistenceMs),
      totalMs: Math.round(performance.now() - totalStartedAt),
      taskCount,
      promptCharacters: prompt.length,
    });
  }
}

export async function listRoadmaps(userId: string) {
  return database().roadmap.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    include: { tasks: { orderBy: { order: 'asc' } } },
  });
}

export async function getRoadmap(userId: string, id: string) {
  const roadmap = await database().roadmap.findFirst({
    where: { id, userId },
    include: { tasks: { orderBy: { order: 'asc' } } },
  });
  if (!roadmap) throw new AppError(404, 'ROADMAP_NOT_FOUND', 'Roadmap was not found.');
  return roadmap;
}

export async function updateRoadmap(userId: string, id: string, data: { status?: 'ACTIVE' | 'PAUSED' | 'COMPLETED' }) {
  await getRoadmap(userId, id);
  return database().roadmap.update({ where: { id }, data });
}

export async function setRoadmapStatus(userId: string, id: string, status: 'ACTIVE' | 'PAUSED' | 'COMPLETED') {
  await getRoadmap(userId, id);
  return database().roadmap.update({ where: { id }, data: { status } });
}

export async function updateRoadmapTask(userId: string, taskId: string, status: 'PENDING' | 'DONE') {
  const client = database();
  const task = await client.roadmapTask.findFirst({
    where: { id: taskId, roadmap: { userId } },
    include: { roadmap: true },
  });
  if (!task) throw new AppError(404, 'TASK_NOT_FOUND', 'Roadmap task was not found.');

  const updated = await client.roadmapTask.update({ where: { id: task.id }, data: { status } });
  if (status === 'DONE') {
    await recordActivity(userId, 'ROADMAP_TASK_COMPLETED', `Completed roadmap task: ${task.title}`, { taskId: task.id });
    await refreshAchievements(userId);
  }
  return updated;
}
