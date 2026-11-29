import type { Request, Response } from 'express';
import { authenticatedUserId } from '../middleware/auth.js';
import { getActivity, getAchievements, getOverview, getSkills, getTrends } from '../services/progress.service.js';

export async function overviewController(req: Request, res: Response): Promise<void> {
  const overview = await getOverview(authenticatedUserId(req));
  res.json({ success: true, message: 'Progress overview loaded.', data: { overview } });
}

export async function activityController(req: Request, res: Response): Promise<void> {
  const activity = await getActivity(authenticatedUserId(req));
  res.json({ success: true, message: 'Activity loaded.', data: { activity } });
}

export async function skillsController(req: Request, res: Response): Promise<void> {
  const skills = await getSkills(authenticatedUserId(req));
  res.json({ success: true, message: 'Skill progress loaded.', data: { skills } });
}

export async function trendsController(req: Request, res: Response): Promise<void> {
  const trends = await getTrends(authenticatedUserId(req));
  res.json({ success: true, message: 'Progress trends loaded.', data: { trends } });
}

export async function achievementsController(req: Request, res: Response): Promise<void> {
  const achievements = await getAchievements(authenticatedUserId(req));
  res.json({ success: true, message: 'Achievements loaded.', data: { achievements } });
}