import { Router } from 'express';
import {
  answerController,
  categoriesController,
  evaluateController,
  getController,
  historyController,
  startController,
} from '../controllers/interview.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { aiRateLimit } from '../middleware/rate-limit.js';
import { asyncHandler } from '../utils/async-handler.js';

export const interviewRouter = Router();

interviewRouter.use(requireAuth);

interviewRouter.get('/categories', asyncHandler(categoriesController));
interviewRouter.post('/start', aiRateLimit, asyncHandler(startController));
interviewRouter.get('/history', asyncHandler(historyController));
interviewRouter.post('/:id/answer', aiRateLimit, asyncHandler(answerController));
interviewRouter.post('/:id/evaluate', aiRateLimit, asyncHandler(evaluateController));
interviewRouter.get('/:id', asyncHandler(getController));