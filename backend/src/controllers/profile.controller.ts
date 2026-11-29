import type { Request, Response } from 'express';
import { getPrismaClient } from '../config/database.js';
import { authenticatedUserId } from '../middleware/auth.js';
import {
  learningGoalCreateSchema,
  learningGoalUpdateSchema,
  profileUpdateSchema,
} from '../schemas/profile.schema.js';
import { AppError } from '../utils/app-error.js';
import { z } from 'zod';

function database() {
  const client = getPrismaClient();
  if (!client) throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Database is not configured.');
  return client;
}

const profileInclude = {
  skills: { include: { skill: true } },
  careerInterests: { include: { careerPath: true }, orderBy: { sortOrder: 'asc' as const } },
  learningGoals: { orderBy: { createdAt: 'desc' as const } },
};

export async function getProfileController(req: Request, res: Response): Promise<void> {
  const profile = await database().studentProfile.findUnique({
    where: { userId: authenticatedUserId(req) },
    include: profileInclude,
  });
  if (!profile) throw new AppError(404, 'PROFILE_NOT_FOUND', 'Student profile was not found.');
  res.json({ success: true, message: 'Student profile loaded.', data: { profile } });
}

export async function updateProfileController(req: Request, res: Response): Promise<void> {
  const userId = authenticatedUserId(req);
  const input = profileUpdateSchema.parse(req.body);
  const client = database();

  if (input.skills) {
    const skillIds = input.skills.map((skill) => skill.skillId);
    const count = await client.skill.count({ where: { id: { in: skillIds } } });
    if (count !== skillIds.length) {
      throw new AppError(400, 'INVALID_SKILL_REFERENCE', 'One or more selected skills are unavailable.');
    }
  }

  if (input.careerInterestIds) {
    const count = await client.careerPath.count({
      where: { id: { in: input.careerInterestIds }, isActive: true },
    });
    if (count !== input.careerInterestIds.length) {
      throw new AppError(400, 'INVALID_CAREER_REFERENCE', 'One or more selected career paths are unavailable.');
    }
  }

  const { skills, careerInterestIds, ...profileFields } = input;
  const profile = await client.studentProfile.update({
    where: { userId },
    data: {
      ...profileFields,
      ...(skills !== undefined
        ? {
          skills: {
            deleteMany: {},
            create: skills.map((skill) => ({
              skillId: skill.skillId,
              proficiency: skill.proficiency,
            })),
          },
        }
        : {}),
      ...(careerInterestIds !== undefined
        ? {
          careerInterests: {
            deleteMany: {},
            create: careerInterestIds.map((careerPathId, sortOrder) => ({
              careerPathId,
              sortOrder,
            })),
          },
        }
        : {}),
    },
    include: profileInclude,
  });

  res.json({ success: true, message: 'Student profile updated.', data: { profile } });
}

export async function listSkillsController(req: Request, res: Response): Promise<void> {
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : undefined;
  const skills = await database().skill.findMany({
    where: category ? { category: { equals: category, mode: 'insensitive' } } : undefined,
    orderBy: [{ category: 'asc' }, { name: 'asc' }],
  });
  res.json({ success: true, message: 'Skills loaded.', data: { skills } });
}

export async function listCareerPathsController(_req: Request, res: Response): Promise<void> {
  const careerPaths = await database().careerPath.findMany({
    where: { isActive: true },
    orderBy: { name: 'asc' },
  });
  res.json({ success: true, message: 'Career paths loaded.', data: { careerPaths } });
}

export async function createLearningGoalController(req: Request, res: Response): Promise<void> {
  const input = learningGoalCreateSchema.parse(req.body);
  const userId = authenticatedUserId(req);
  const profile = await database().studentProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (!profile) throw new AppError(404, 'PROFILE_NOT_FOUND', 'Student profile was not found.');

  const goal = await database().learningGoal.create({
    data: {
      profileId: profile.id,
      title: input.title,
      description: input.description,
      targetDate: input.targetDate ? new Date(`${input.targetDate}T00:00:00.000Z`) : input.targetDate,
    },
  });
  res.status(201).json({ success: true, message: 'Learning goal created.', data: { goal } });
}

export async function updateLearningGoalController(req: Request, res: Response): Promise<void> {
  const input = learningGoalUpdateSchema.parse(req.body);
  const userId = authenticatedUserId(req);
  const goalId = z.string().uuid().parse(req.params.goalId);
  const goal = await database().learningGoal.findFirst({
    where: { id: goalId, profile: { userId } },
    select: { id: true },
  });
  if (!goal) throw new AppError(404, 'GOAL_NOT_FOUND', 'Learning goal was not found.');

  const updatedGoal = await database().learningGoal.update({
    where: { id: goal.id },
    data: {
      ...input,
      ...(input.targetDate !== undefined
        ? {
          targetDate: input.targetDate
            ? new Date(`${input.targetDate}T00:00:00.000Z`)
            : null,
        }
        : {}),
    },
  });
  res.json({ success: true, message: 'Learning goal updated.', data: { goal: updatedGoal } });
}

export async function deleteLearningGoalController(req: Request, res: Response): Promise<void> {
  const userId = authenticatedUserId(req);
  const goalId = z.string().uuid().parse(req.params.goalId);
  const goal = await database().learningGoal.findFirst({
    where: { id: goalId, profile: { userId } },
    select: { id: true },
  });
  if (!goal) throw new AppError(404, 'GOAL_NOT_FOUND', 'Learning goal was not found.');
  await database().learningGoal.delete({ where: { id: goal.id } });
  res.json({ success: true, message: 'Learning goal deleted.', data: { deleted: true } });
}
