import { Router } from 'express';
import {
  completeController,
  listController,
  listRecommendationsController,
  progressController,
  recommendController,
  startController,
} from '../controllers/project.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { aiRateLimit } from '../middleware/rate-limit.js';
import { asyncHandler } from '../utils/async-handler.js';

export const projectRouter = Router();

projectRouter.use(requireAuth);

projectRouter.post('/recommend', aiRateLimit, asyncHandler(recommendController));
projectRouter.get('/recommendations', asyncHandler(listRecommendationsController));
projectRouter.get('/', asyncHandler(listController));
projectRouter.post('/:id/start', asyncHandler(startController));
projectRouter.patch('/:id/progress', asyncHandler(progressController));
projectRouter.post('/:id/complete', asyncHandler(completeController));