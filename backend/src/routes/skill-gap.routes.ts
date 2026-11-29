import { Router } from 'express';
import {
  analyzeController,
  getController,
  listController,
  refreshController,
} from '../controllers/skill-gap.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { aiRateLimit } from '../middleware/rate-limit.js';
import { asyncHandler } from '../utils/async-handler.js';

export const skillGapRouter = Router();

skillGapRouter.use(requireAuth);

skillGapRouter.post('/analyze', aiRateLimit, asyncHandler(analyzeController));
skillGapRouter.post('/refresh', aiRateLimit, asyncHandler(refreshController));
skillGapRouter.get('/', asyncHandler(listController));
skillGapRouter.get('/:id', asyncHandler(getController));