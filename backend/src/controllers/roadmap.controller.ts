import type { Request, Response } from 'express';
import { param } from '../utils/param.js';
import { authenticatedUserId } from '../middleware/auth.js';
import { requestAbortSignal } from '../utils/request-signal.js';
import {
  roadmapGenerateSchema,
  roadmapTaskUpdateSchema,
  roadmapUpdateSchema,
} from '../schemas/roadmap.schema.js';
import {
  generateRoadmap,
  getRoadmap,
  listRoadmaps,
  setRoadmapStatus,
  updateRoadmap,
  updateRoadmapTask,
} from '../services/roadmap.service.js';

export async function generateController(req: Request, res: Response): Promise<void> {
  const startedAt = performance.now();
  const input = roadmapGenerateSchema.parse(req.body);
  try {
    const roadmap = await generateRoadmap(authenticatedUserId(req), input, requestAbortSignal(req, res));
    res.status(201).json({ success: true, message: 'Roadmap generated.', data: { roadmap } });
  } finally {
    console.info('[roadmap-generation] backend request timing', {
      processingMs: Math.round(performance.now() - startedAt),
    });
  }
}

export async function listController(req: Request, res: Response): Promise<void> {
  const roadmaps = await listRoadmaps(authenticatedUserId(req));
  res.json({ success: true, message: 'Roadmaps loaded.', data: { roadmaps } });
}

export async function getController(req: Request, res: Response): Promise<void> {
  const roadmap = await getRoadmap(authenticatedUserId(req), param(req, 'id'));
  res.json({ success: true, message: 'Roadmap loaded.', data: { roadmap } });
}

export async function updateController(req: Request, res: Response): Promise<void> {
  const input = roadmapUpdateSchema.parse(req.body);
  const roadmap = await updateRoadmap(authenticatedUserId(req), param(req, 'id'), input);
  res.json({ success: true, message: 'Roadmap updated.', data: { roadmap } });
}

export async function updateTaskController(req: Request, res: Response): Promise<void> {
  const input = roadmapTaskUpdateSchema.parse(req.body);
  const task = await updateRoadmapTask(authenticatedUserId(req), param(req, 'taskId'), input.status);
  res.json({ success: true, message: 'Roadmap task updated.', data: { task } });
}

export async function pauseController(req: Request, res: Response): Promise<void> {
  const roadmap = await setRoadmapStatus(authenticatedUserId(req), param(req, 'id'), 'PAUSED');
  res.json({ success: true, message: 'Roadmap paused.', data: { roadmap } });
}

export async function resumeController(req: Request, res: Response): Promise<void> {
  const roadmap = await setRoadmapStatus(authenticatedUserId(req), param(req, 'id'), 'ACTIVE');
  res.json({ success: true, message: 'Roadmap resumed.', data: { roadmap } });
}