import type { Request, Response } from 'express';
import { param } from '../utils/param.js';
import { authenticatedUserId } from '../middleware/auth.js';
import { requestAbortSignal } from '../utils/request-signal.js';
import { interviewAnswerSchema, interviewStartSchema } from '../schemas/interview.schema.js';
import {
  evaluateInterview,
  getInterview,
  listInterviewCategories,
  listInterviewHistory,
  startInterview,
  submitAnswer,
} from '../services/interview.service.js';

export async function categoriesController(_req: Request, res: Response): Promise<void> {
  res.json({ success: true, message: 'Interview categories loaded.', data: { categories: listInterviewCategories() } });
}

export async function startController(req: Request, res: Response): Promise<void> {
  const input = interviewStartSchema.parse(req.body);
  const session = await startInterview(authenticatedUserId(req), input, requestAbortSignal(req, res));
  res.status(201).json({ success: true, message: 'Interview session started.', data: { session } });
}

export async function answerController(req: Request, res: Response): Promise<void> {
  const input = interviewAnswerSchema.parse(req.body);
  const answer = await submitAnswer(authenticatedUserId(req), param(req, 'id'), input.questionId, input.answer);
  res.status(201).json({ success: true, message: 'Answer saved.', data: { answer } });
}

export async function evaluateController(req: Request, res: Response): Promise<void> {
  const session = await evaluateInterview(authenticatedUserId(req), param(req, 'id'), requestAbortSignal(req, res));
  res.json({ success: true, message: 'Interview evaluated.', data: { session } });
}

export async function historyController(req: Request, res: Response): Promise<void> {
  const sessions = await listInterviewHistory(authenticatedUserId(req));
  res.json({ success: true, message: 'Interview history loaded.', data: { sessions } });
}

export async function getController(req: Request, res: Response): Promise<void> {
  const session = await getInterview(authenticatedUserId(req), param(req, 'id'));
  res.json({ success: true, message: 'Interview session loaded.', data: { session } });
}