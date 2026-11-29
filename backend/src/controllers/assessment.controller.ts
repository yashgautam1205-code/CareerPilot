import type { Request, Response } from 'express';
import { param } from '../utils/param.js';
import { authenticatedUserId } from '../middleware/auth.js';
import { requestAbortSignal } from '../utils/request-signal.js';
import { assessmentGenerateSchema, assessmentSubmitSchema } from '../schemas/assessment.schema.js';
import {
  generateAssessment,
  getAssessment,
  getAssessmentResult,
  listAssessmentCategories,
  listAssessmentHistory,
  submitAssessment,
} from '../services/assessment.service.js';

export async function categoriesController(_req: Request, res: Response): Promise<void> {
  res.json({ success: true, message: 'Assessment categories loaded.', data: { categories: listAssessmentCategories() } });
}

export async function generateController(req: Request, res: Response): Promise<void> {
  const input = assessmentGenerateSchema.parse(req.body);
  const assessment = await generateAssessment(authenticatedUserId(req), input, requestAbortSignal(req, res));
  res.status(201).json({ success: true, message: 'Assessment generated.', data: { assessment } });
}

export async function getController(req: Request, res: Response): Promise<void> {
  const assessment = await getAssessment(authenticatedUserId(req), param(req, 'assessmentId'));
  res.json({ success: true, message: 'Assessment loaded.', data: { assessment } });
}

export async function submitController(req: Request, res: Response): Promise<void> {
  const input = assessmentSubmitSchema.parse(req.body);
  const result = await submitAssessment(authenticatedUserId(req), param(req, 'assessmentId'), input.answers);
  res.json({ success: true, message: 'Assessment submitted.', data: { result } });
}

export async function historyController(req: Request, res: Response): Promise<void> {
  const results = await listAssessmentHistory(authenticatedUserId(req));
  res.json({ success: true, message: 'Assessment history loaded.', data: { results } });
}

export async function resultController(req: Request, res: Response): Promise<void> {
  const result = await getAssessmentResult(authenticatedUserId(req), param(req, 'resultId'));
  res.json({ success: true, message: 'Assessment result loaded.', data: { result } });
}