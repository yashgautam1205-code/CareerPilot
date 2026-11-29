import type { Request, Response } from 'express';
import { param } from '../utils/param.js';
import { authenticatedUserId } from '../middleware/auth.js';
import { requestAbortSignal } from '../utils/request-signal.js';
import { projectProgressSchema, projectRecommendSchema } from '../schemas/project.schema.js';
import {
  completeProject,
  listProjectRecommendations,
  listStudentProjects,
  recommendProjects,
  startProject,
  updateProjectProgress,
} from '../services/project.service.js';

export async function recommendController(req: Request, res: Response): Promise<void> {
  const input = projectRecommendSchema.parse(req.body);
  const projects = await recommendProjects(authenticatedUserId(req), input, requestAbortSignal(req, res));
  res.status(201).json({ success: true, message: 'Project recommendations generated.', data: { projects } });
}

export async function listRecommendationsController(req: Request, res: Response): Promise<void> {
  const projects = await listProjectRecommendations(authenticatedUserId(req));
  res.json({ success: true, message: 'Project recommendations loaded.', data: { projects } });
}

export async function listController(req: Request, res: Response): Promise<void> {
  const projects = await listStudentProjects(authenticatedUserId(req));
  res.json({ success: true, message: 'Projects loaded.', data: { projects } });
}

export async function startController(req: Request, res: Response): Promise<void> {
  const project = await startProject(authenticatedUserId(req), param(req, 'id'));
  res.status(201).json({ success: true, message: 'Project started.', data: { project } });
}

export async function progressController(req: Request, res: Response): Promise<void> {
  const input = projectProgressSchema.parse(req.body);
  const project = await updateProjectProgress(authenticatedUserId(req), param(req, 'id'), input);
  res.json({ success: true, message: 'Project progress updated.', data: { project } });
}

export async function completeController(req: Request, res: Response): Promise<void> {
  const project = await completeProject(authenticatedUserId(req), param(req, 'id'));
  res.json({ success: true, message: 'Project completed.', data: { project } });
}