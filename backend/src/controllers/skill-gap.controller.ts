import type { Request, Response } from 'express';
import { param } from '../utils/param.js';
import { authenticatedUserId } from '../middleware/auth.js';
import { requestAbortSignal } from '../utils/request-signal.js';
import { skillGapAnalyzeSchema, skillGapRefreshSchema } from '../schemas/skill-gap.schema.js';
import {
  analyzeSkillGaps,
  getSkillGap,
  listSkillGaps,
  refreshSkillGap,
} from '../services/skill-gap.service.js';

export async function analyzeController(req: Request, res: Response): Promise<void> {
  const input = skillGapAnalyzeSchema.parse(req.body);
  const report = await analyzeSkillGaps(authenticatedUserId(req), input, requestAbortSignal(req, res));
  res.status(201).json({ success: true, message: 'Skill-gap analysis generated.', data: { report } });
}

export async function listController(req: Request, res: Response): Promise<void> {
  const reports = await listSkillGaps(authenticatedUserId(req));
  res.json({ success: true, message: 'Skill-gap reports loaded.', data: { reports } });
}

export async function getController(req: Request, res: Response): Promise<void> {
  const report = await getSkillGap(authenticatedUserId(req), param(req, 'id'));
  res.json({ success: true, message: 'Skill-gap report loaded.', data: { report } });
}

export async function refreshController(req: Request, res: Response): Promise<void> {
  const input = skillGapRefreshSchema.parse(req.body ?? {});
  const report = await refreshSkillGap(authenticatedUserId(req), input.skillGapId, requestAbortSignal(req, res));
  res.status(201).json({ success: true, message: 'Skill-gap analysis refreshed.', data: { report } });
}