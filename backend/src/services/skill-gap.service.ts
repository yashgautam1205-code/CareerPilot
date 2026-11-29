import { getPrismaClient } from '../config/database.js';
import { AppError } from '../utils/app-error.js';
import { generateStructured } from './ai-provider.js';
import { buildStudentProfileContext } from './profile-context.js';
import {
  skillGapGenerationSchema,
  skillGapOutputSchema,
  type skillGapAnalyzeSchema,
} from '../schemas/skill-gap.schema.js';
import type { z } from 'zod';

function database() {
  const client = getPrismaClient();
  if (!client) throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Database is not configured.');
  return client;
}

type AnalyzeInput = z.infer<typeof skillGapAnalyzeSchema>;
type GapItem = z.infer<typeof skillGapOutputSchema>['gaps'][number];

async function assessmentSummary(userId: string): Promise<string> {
  const results = await database().assessmentResult.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: 5,
  });
  if (!results.length) return 'No completed assessments yet.';
  return results
    .map((result) => `- assessment ${result.id.slice(0, 8)}: score ${result.score}%`)
    .join('\n');
}

function mockGaps(skills: Array<{ skillName: string; requiredLevel: number }>) {
  return {
    summary: 'Recorded profile skills were compared with target skill requirements.',
    gaps: skills.map((skill) => ({
      skillName: skill.skillName,
      requiredProficiency: skill.requiredLevel,
      reason: `${skill.skillName} is listed as a target requirement for this career.`,
      resources: [`Practice ${skill.skillName} with a small, measurable exercise.`],
    })),
  };
}

export async function analyzeSkillGaps(userId: string, input: AnalyzeInput, signal?: AbortSignal) {
  const client = database();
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
  const [context, assessments, career, skillCatalog] = await Promise.all([
    contextPromise,
    assessmentSummary(userId),
    client.careerPath.findFirst({
      where: {
        isActive: true,
        OR: [
          { name: { equals: input.careerTitle, mode: 'insensitive' } },
          ...(input.careerSlug ? [{ slug: input.careerSlug }] : []),
        ],
      },
      include: { skillRequirements: { include: { skill: true } } },
    }),
    client.skill.findMany({ orderBy: { name: 'asc' }, take: 100 }),
  ]);
  if (!skillCatalog.length) {
    throw new AppError(503, 'SKILL_CATALOG_UNAVAILABLE', 'Skill-gap analysis is unavailable until the skill catalog is configured.');
  }

  const catalogRequirements = career?.skillRequirements.map((requirement) => ({
    skillName: requirement.skill.name,
    requiredLevel: requirement.requiredLevel,
    importance: requirement.importance,
  })) ?? [];
  const customCareer = !career;
  const allowedSkills = customCareer
    ? skillCatalog.map((skill) => skill.name)
    : catalogRequirements.map((requirement) => requirement.skillName);
  if (!allowedSkills.length) {
    throw new AppError(503, 'CAREER_REQUIREMENTS_UNAVAILABLE', 'No catalog skill requirements are available for this career.');
  }

  const directSkills = (input.skills ?? []).map((skill) => skill.trim()).filter(Boolean);
  const experienceProficiency = input.experienceLevel === 'ADVANCED' ? 4 : input.experienceLevel === 'INTERMEDIATE' ? 3 : 2;
  let recordedSkills = context.recordedSkills;
  if (directSkills.length) {
    const byName = new Map(skillCatalog.map((skill) => [skill.name.toLowerCase(), skill]));
    const seen = new Set<string>();
    recordedSkills = directSkills.flatMap((name) => {
      const match = byName.get(name.toLowerCase());
      const key = (match?.name ?? name).toLowerCase();
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ id: match?.id ?? name, name: match?.name ?? name, proficiency: experienceProficiency }];
    });
  }
  const recorded = new Map(recordedSkills.map((skill) => [skill.name.toLowerCase(), skill.proficiency]));
  const targetSkills = customCareer ? [] : catalogRequirements;

  const contextLines = [context.summary];
  if (input.experienceLevel) contextLines.push(`Self-reported experience level: ${input.experienceLevel}`);
  if (directSkills.length) contextLines.push(`Current skills: ${directSkills.join(', ')}`);
  if (input.additionalKnowledge) contextLines.push(`Additional knowledge: ${input.additionalKnowledge}`);
  const studentContext = contextLines.join('\n');

  const draft = await generateStructured({
    task: 'skill-gap-analysis',
    system: 'You are a careful skill-gap analyst. Current proficiency comes only from the student’s saved self-assessed profile levels; an unrecorded skill has level 0. Assessment results may inform explanations and next steps, but do not translate assessment scores into skill levels. Use only the supplied skill catalog; never invent a skill, qualification, or assessment result.',
    prompt: [
      `Target career: ${input.careerTitle}.`,
      customCareer
        ? 'This career is not in the verified career catalog. Select 3-8 relevant skills from the supplied skill catalog and estimate their target proficiency from 1 to 5; these are estimates, not verified career requirements.'
        : 'Use every supplied verified career requirement exactly once. Do not change its skill name or target proficiency.',
      'Return a concise summary and one gap item per applicable skill with requiredProficiency, a specific reason, and practical resources.',
      'Do not generate current proficiency, readiness scores, gap levels, or priority; the server computes them from saved profile levels and catalog requirements.',
      customCareer ? '' : `Verified target skills and levels: ${JSON.stringify(targetSkills)}.`,
      `Available skill catalog: ${JSON.stringify(skillCatalog.map((skill) => skill.name))}.`,
      'Student context:',
      studentContext,
      'Recent assessment results:',
      assessments,
    ].join('\n'),
    schema: skillGapGenerationSchema,
    mock: () => mockGaps(customCareer
      ? allowedSkills.slice(0, 8).map((skillName) => ({ skillName, requiredLevel: 3 }))
      : targetSkills),
    numPredict: 800,
    timeoutMs: 180_000,
    signal,
  });

  const effectiveTargetSkills = customCareer
    ? draft.gaps
      .map((gap) => ({
        skillName: allowedSkills.find((name) => name.toLowerCase() === gap.skillName.toLowerCase()) ?? null,
        requiredLevel: gap.requiredProficiency,
        importance: 'IMPORTANT',
      }))
      .filter((item): item is { skillName: string; requiredLevel: number; importance: string } => item.skillName !== null)
    : targetSkills;

  const draftBySkill = new Map<string, { reason: string; resources: string[] }>();
  for (const gap of draft.gaps) {
    const key = gap.skillName.trim().toLowerCase();
    if (!draftBySkill.has(key)) draftBySkill.set(key, { reason: gap.reason, resources: gap.resources });
  }

  const seenSkills = new Set<string>();
  const gaps: GapItem[] = [];
  for (const requirement of effectiveTargetSkills) {
    const skillName = requirement.skillName;
    const key = skillName.toLowerCase();
    if (seenSkills.has(key)) continue;
    seenSkills.add(key);
    const aiGap = draftBySkill.get(key);
    const currentProficiency = recorded.get(key) ?? 0;
    const requiredProficiency = requirement.requiredLevel;
    const gapLevel = currentProficiency >= requiredProficiency
      ? 'STRONG'
      : currentProficiency > 0
        ? 'DEVELOPING'
        : 'MISSING';
    const difference = requiredProficiency - currentProficiency;
    const priority = difference <= 0 ? 'LOW' : difference >= 3 || currentProficiency === 0 ? 'HIGH' : 'MEDIUM';
    gaps.push({
      skillName,
      currentProficiency,
      requiredProficiency,
      gapLevel,
      priority,
      reason: aiGap?.reason ?? `${skillName} is a verified requirement for ${input.careerTitle} at target proficiency ${requiredProficiency} of 5.`,
      resources: aiGap?.resources.length ? aiGap.resources : [`Practice ${skillName} with a small, measurable exercise and track your progress.`],
    });
  }

  if (!gaps.length) {
    throw new AppError(502, 'AI_INVALID_RESPONSE', 'The local AI returned no skill requirements.');
  }

  const totalWeight = effectiveTargetSkills.reduce((sum, item) =>
    sum + (item.importance === 'CORE' ? 2 : item.importance === 'IMPORTANT' ? 1.5 : 1), 0);
  const readinessPoints = gaps.reduce((sum, gap) => {
    const target = effectiveTargetSkills.find((item) => item.skillName === gap.skillName);
    const weight = target?.importance === 'CORE' ? 2 : target?.importance === 'IMPORTANT' ? 1.5 : 1;
    const progress = gap.requiredProficiency ? Math.min(gap.currentProficiency / gap.requiredProficiency, 1) : 1;
    return sum + weight * progress;
  }, 0);
  const overallReadiness = totalWeight ? Math.round((readinessPoints / totalWeight) * 100) : 0;
  const summary = [
    draft.summary,
    `Calculated readiness is ${overallReadiness}% based on saved self-assessed proficiency versus ${gaps.length} catalog skills.`,
    ...(customCareer ? ['Target skills and levels for this unlisted career are estimates from the existing skill catalog.'] : []),
  ].join(' ');
  const validated = skillGapOutputSchema.safeParse({ overallReadiness, summary, gaps });
  if (!validated.success) {
    throw new AppError(502, 'AI_INVALID_RESPONSE', 'The local AI skill-gap analysis did not match the required format.');
  }

  const saved = await client.skillGap.create({
    data: {
      userId,
      careerTitle: input.careerTitle,
      overallReadiness: validated.data.overallReadiness,
      summary: validated.data.summary,
      gaps: validated.data.gaps as unknown as object,
    },
  });
  return saved;
}

export async function listSkillGaps(userId: string) {
  return database().skillGap.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 20 });
}

export async function getSkillGap(userId: string, id: string) {
  const gap = await database().skillGap.findFirst({ where: { id, userId } });
  if (!gap) throw new AppError(404, 'SKILL_GAP_NOT_FOUND', 'Skill-gap report was not found.');
  return gap;
}

export async function refreshSkillGap(userId: string, skillGapId?: string, signal?: AbortSignal) {
  const client = database();
  const existing = skillGapId
    ? await client.skillGap.findFirst({ where: { id: skillGapId, userId } })
    : await client.skillGap.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' } });
  if (!existing) throw new AppError(404, 'SKILL_GAP_NOT_FOUND', 'No skill-gap report to refresh.');
  return analyzeSkillGaps(userId, { careerTitle: existing.careerTitle }, signal);
}
