import { getPrismaClient } from '../config/database.js';
import { AppError } from '../utils/app-error.js';
import { generateStructured } from './ai-provider.js';
import { buildStudentContext } from './profile-context.js';
import { recordActivity, refreshAchievements } from './activity.service.js';
import { projectListOutputSchema, type projectRecommendSchema } from '../schemas/project.schema.js';
import type { z } from 'zod';

function database() {
  const client = getPrismaClient();
  if (!client) throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Database is not configured.');
  return client;
}

type RecommendInput = z.infer<typeof projectRecommendSchema>;

function mockProjects(input: RecommendInput, gapSkills: string[]) {
  return {
    projects: Array.from({ length: input.count }).map((_, index) => ({
      title: `${input.careerTitle} practice project ${index + 1}`,
      category: 'Web development',
      difficulty: input.difficulty,
      description: 'A practical project to apply core skills.',
      problemStatement: 'Build a small application that solves a real problem.',
      skillsRequired: gapSkills.length
        ? [gapSkills[index % gapSkills.length], 'Problem solving']
        : ['Programming', 'Problem solving'],
      technologies: ['TypeScript', 'React'],
      learningObjectives: gapSkills.length
        ? [`Practice ${gapSkills[index % gapSkills.length]} in a focused project`, 'Apply core concepts']
        : ['Apply core concepts', 'Practice building'],
      features: ['Core feature', 'Optional feature'],
      milestones: ['Set up the project', 'Implement the core feature', 'Polish and document'],
      duration: '1-2 weeks',
      outcome: 'A working project to showcase.',
      evaluationCriteria: ['Works correctly', 'Clean code'],
    })),
  };
}

export async function recommendProjects(userId: string, input: RecommendInput, signal?: AbortSignal) {
  const client = database();
  const [context, latestGap] = await Promise.all([
    buildStudentContext(userId),
    client.skillGap.findFirst({
      where: { userId, careerTitle: { equals: input.careerTitle, mode: 'insensitive' } },
      orderBy: { createdAt: 'desc' },
      select: { gaps: true },
    }),
  ]);
  const priorityGaps = latestGap
    ? (latestGap.gaps as Array<{ skillName: string; priority: string }>)
      .filter((gap) => gap.priority === 'HIGH' || gap.priority === 'MEDIUM')
      .slice(0, 8)
    : [];
  const gapSummary = priorityGaps.length
    ? `Verified priority skill gaps for this career: ${priorityGaps.map((gap) => `${gap.skillName} (${gap.priority})`).join(', ')}.`
    : 'No verified priority skill gaps are recorded for this career. Use only the student profile and learning goals; do not claim a gap report exists.';
  const output = await generateStructured({
    task: 'project-recommendations',
    system: 'You are a practical project mentor. Recommend feasible projects with clear learning outcomes. Use only recorded profile data and the supplied verified gaps; never claim an unrecorded skill or gap.',
    prompt: [
      `Suggest exactly ${input.count} ${input.difficulty} projects for a student targeting ${input.careerTitle}.`,
      'Use the exact requested difficulty. Each project must identify a real problem, technologies, required skills, staged milestones, and measurable learning outcomes.',
      priorityGaps.length
        ? 'Every project must address at least one named verified priority gap in skillsRequired or learningObjectives.'
        : 'Do not label any skill as a verified gap; match project scope to the recorded profile and goals.',
      'Do not invent external links, repositories, credentials, or prior experience.',
      'Student context:',
      context,
      gapSummary,
    ].join('\n'),
    schema: projectListOutputSchema,
    mock: () => mockProjects(input, priorityGaps.map((gap) => gap.skillName)),
    numPredict: Math.min(1000, 250 + input.count * 140),
    timeoutMs: Math.min(240_000, 120_000 + input.count * 15_000),
    signal,
  });
  if (
    output.projects.length !== input.count
    || new Set(output.projects.map((project) => project.title.trim().toLowerCase())).size !== output.projects.length
    || output.projects.some((project) =>
      project.difficulty !== input.difficulty
      || project.title.trim().length < 8
      || project.description.trim().length < 30
      || project.problemStatement.trim().length < 30
      || project.outcome.trim().length < 20
      || (priorityGaps.length > 0 && !priorityGaps.some((gap) =>
        [...project.skillsRequired, ...project.learningObjectives]
          .some((value) => value.toLowerCase().includes(gap.skillName.toLowerCase())),
      )),
    )
  ) {
    throw new AppError(502, 'AI_INVALID_RESPONSE', 'The local AI returned incomplete or mismatched project recommendations. Please retry.');
  }

  const created = await database().$transaction(
    output.projects.map((project) => client.projectRecommendation.create({ data: { userId, ...project } })),
  );
  return created;
}

export async function listProjectRecommendations(userId: string) {
  return database().projectRecommendation.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 20 });
}

export async function listStudentProjects(userId: string) {
  return database().studentProject.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } });
}

export async function startProject(userId: string, recommendationId: string) {
  const client = database();
  const recommendation = await client.projectRecommendation.findFirst({ where: { id: recommendationId, userId } });
  if (!recommendation) throw new AppError(404, 'RECOMMENDATION_NOT_FOUND', 'Project recommendation was not found.');

  const existing = await client.studentProject.findFirst({ where: { userId, recommendationId } });
  if (existing) return existing;

  return client.studentProject.create({
    data: {
      userId,
      recommendationId,
      title: recommendation.title,
      status: 'IN_PROGRESS',
      milestones: recommendation.milestones as object,
    },
  });
}

export async function updateProjectProgress(
  userId: string,
  projectId: string,
  input: { progress: number; milestone?: string },
) {
  const client = database();
  const project = await client.studentProject.findFirst({ where: { id: projectId, userId } });
  if (!project) throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project was not found.');

  const updated = await client.studentProject.update({
    where: { id: project.id },
    data: { progress: input.progress, status: project.status === 'COMPLETED' ? 'COMPLETED' : 'IN_PROGRESS' },
  });
  await recordActivity(userId, 'PROJECT_MILESTONE', input.milestone ?? `Progress ${input.progress}% on ${project.title}`, {
    projectId: project.id,
    progress: input.progress,
  });
  return updated;
}

export async function completeProject(userId: string, projectId: string) {
  const client = database();
  const project = await client.studentProject.findFirst({ where: { id: projectId, userId } });
  if (!project) throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project was not found.');

  const updated = await client.studentProject.update({
    where: { id: project.id },
    data: { status: 'COMPLETED', progress: 100 },
  });
  await recordActivity(userId, 'PROJECT_COMPLETED', `Completed project: ${project.title}`, { projectId: project.id });
  await refreshAchievements(userId);
  return updated;
}
