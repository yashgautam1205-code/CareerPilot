import { ActivityType, Prisma } from '@prisma/client';
import { getPrismaClient } from '../config/database.js';
import { AppError } from '../utils/app-error.js';

function database() {
  const client = getPrismaClient();
  if (!client) throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Database is not configured.');
  return client;
}

export async function recordActivity(
  userId: string,
  type: ActivityType,
  description: string,
  meta?: Record<string, unknown>,
): Promise<void> {
  await database().activityRecord.create({
    data: {
      userId,
      type,
      description,
      meta: meta === undefined ? Prisma.JsonNull : (meta as Prisma.InputJsonValue),
    },
  });
}

interface AchievementDefinition {
  code: string;
  title: string;
  description: string;
}

const ACHIEVEMENTS: AchievementDefinition[] = [
  { code: 'FIRST_ASSESSMENT', title: 'First Steps', description: 'Completed your first skill assessment.' },
  { code: 'ASSESSMENT_ACE', title: 'High Achiever', description: 'Scored 80% or higher on an assessment.' },
  { code: 'SKILL_CURATOR', title: 'Skill Curator', description: 'Added your first skill to your profile.' },
  { code: 'ROADMAP_TASKS_5', title: 'Momentum', description: 'Completed five roadmap tasks.' },
  { code: 'FIRST_PROJECT', title: 'Builder', description: 'Completed your first project.' },
  { code: 'CAREER_EXPLORER', title: 'Career Explorer', description: 'Generated career recommendations.' },
];

/**
 * Idempotently unlocks achievements that the student has actually earned based
 * on verified database records. Never invents progress.
 */
export async function refreshAchievements(userId: string): Promise<void> {
  const client = database();
  const [assessmentCount, bestScore, skillCount, doneTasks, completedProjects, recommendationCount] = await Promise.all([
    client.assessmentResult.count({ where: { userId } }),
    client.assessmentResult.aggregate({ where: { userId }, _max: { score: true } }),
    client.studentSkill.count({ where: { profile: { userId } } }),
    client.roadmapTask.count({ where: { roadmap: { userId }, status: 'DONE' } }),
    client.studentProject.count({ where: { userId, status: 'COMPLETED' } }),
    client.careerRecommendation.count({ where: { userId } }),
  ]);

  const earned = new Set<string>();
  if (assessmentCount >= 1) earned.add('FIRST_ASSESSMENT');
  if ((bestScore._max.score ?? 0) >= 80) earned.add('ASSESSMENT_ACE');
  if (skillCount >= 1) earned.add('SKILL_CURATOR');
  if (doneTasks >= 5) earned.add('ROADMAP_TASKS_5');
  if (completedProjects >= 1) earned.add('FIRST_PROJECT');
  if (recommendationCount >= 1) earned.add('CAREER_EXPLORER');

  for (const definition of ACHIEVEMENTS) {
    if (!earned.has(definition.code)) continue;
    await client.achievement.upsert({
      where: { userId_code: { userId, code: definition.code } },
      update: {},
      create: {
        userId,
        code: definition.code,
        title: definition.title,
        description: definition.description,
      },
    });
  }
}