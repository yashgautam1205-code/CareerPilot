import { Router } from 'express';
import {
  achievementsController,
  activityController,
  overviewController,
  skillsController,
  trendsController,
} from '../controllers/progress.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../utils/async-handler.js';

export const progressRouter = Router();

progressRouter.use(requireAuth);

progressRouter.get('/overview', asyncHandler(overviewController));
progressRouter.get('/activity', asyncHandler(activityController));
progressRouter.get('/skills', asyncHandler(skillsController));
progressRouter.get('/trends', asyncHandler(trendsController));
progressRouter.get('/achievements', asyncHandler(achievementsController));