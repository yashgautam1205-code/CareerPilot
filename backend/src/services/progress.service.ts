import { getPrismaClient } from '../config/database.js';
import { AppError } from '../utils/app-error.js';
import { refreshAchievements } from './activity.service.js';

function database() {
  const client = getPrismaClient();
  if (!client) throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Database is not configured.');
  return client;
}

export async function getOverview(userId: string) {
  const client = database();
  const [
    skillsAcquired,
    assessmentsCompleted,
    assessmentAgg,
    tasksCompleted,
    totalTasks,
    projectsCompleted,
    projectsInProgress,
    projectProgressAverage,
    learningActivities,
    latestGap,
  ] = await Promise.all([
    client.studentSkill.count({ where: { profile: { userId }, proficiency: { gt: 0 } } }),
    client.assessmentResult.count({ where: { userId } }),
    client.assessmentResult.aggregate({ where: { userId }, _avg: { score: true } }),
    client.roadmapTask.count({ where: { roadmap: { userId }, status: 'DONE' } }),
    client.roadmapTask.count({ where: { roadmap: { userId } } }),
    client.studentProject.count({ where: { userId, status: 'COMPLETED' } }),
    client.studentProject.count({ where: { userId, status: 'IN_PROGRESS' } }),
    client.studentProject.aggregate({ where: { userId, status: 'IN_PROGRESS' }, _avg: { progress: true } }),
    client.activityRecord.count({ where: { userId, type: 'LEARNING_ACTIVITY' } }),
    client.skillGap.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' } }),
  ]);

  return {
    skillsAcquired,
    assessmentsCompleted,
    averageAssessmentScore: assessmentAgg._avg.score === null ? null : Math.round(assessmentAgg._avg.score),
    roadmapCompletion: totalTasks ? Math.round((tasksCompleted / totalTasks) * 100) : 0,
    tasksCompleted,
    totalTasks,
    projectsCompleted,
    projectsInProgress,
    projectProgressAverage: projectProgressAverage._avg.progress === null
      ? null
      : Math.round(projectProgressAverage._avg.progress),
    learningActivities,
    careerReadiness: latestGap?.overallReadiness ?? null,
  };
}

export async function getActivity(userId: string) {
  return database().activityRecord.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
}

export async function getSkills(userId: string) {
  return database().studentSkill.findMany({
    where: { profile: { userId }, proficiency: { gt: 0 } },
    include: { skill: true },
    orderBy: { updatedAt: 'desc' },
  });
}

export async function getTrends(userId: string) {
  const client = database();
  const historyLimit = 60;
  const [assessments, gaps] = await Promise.all([
    client.assessmentResult.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: historyLimit,
      select: { createdAt: true, score: true, assessment: { select: { category: true } } },
    }),
    client.skillGap.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: historyLimit,
      select: { createdAt: true, overallReadiness: true, careerTitle: true },
    }),
  ]);
  return {
    assessments: assessments.reverse().map((entry) => ({ date: entry.createdAt, score: entry.score, category: entry.assessment.category })),
    readiness: gaps.reverse().map((entry) => ({ date: entry.createdAt, readiness: entry.overallReadiness, career: entry.careerTitle })),
  };
}

export async function getAchievements(userId: string) {
  await refreshAchievements(userId);
  return database().achievement.findMany({ where: { userId }, orderBy: { unlockedAt: 'desc' } });
}
