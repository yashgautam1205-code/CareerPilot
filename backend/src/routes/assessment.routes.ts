import { Router } from 'express';
import {
  categoriesController,
  generateController,
  getController,
  historyController,
  resultController,
  submitController,
} from '../controllers/assessment.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { aiRateLimit } from '../middleware/rate-limit.js';
import { asyncHandler } from '../utils/async-handler.js';

export const assessmentRouter = Router();

assessmentRouter.use(requireAuth);

assessmentRouter.get('/categories', asyncHandler(categoriesController));
assessmentRouter.post('/generate', aiRateLimit, asyncHandler(generateController));
assessmentRouter.get('/history', asyncHandler(historyController));
assessmentRouter.get('/results/:resultId', asyncHandler(resultController));
assessmentRouter.post('/:assessmentId/submit', asyncHandler(submitController));
assessmentRouter.get('/:assessmentId', asyncHandler(getController));