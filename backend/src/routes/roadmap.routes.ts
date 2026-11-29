import { Router } from 'express';
import {
  generateController,
  getController,
  listController,
  pauseController,
  resumeController,
  updateController,
  updateTaskController,
} from '../controllers/roadmap.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { aiRateLimit } from '../middleware/rate-limit.js';
import { asyncHandler } from '../utils/async-handler.js';

export const roadmapRouter = Router();

roadmapRouter.use(requireAuth);

roadmapRouter.post('/generate', aiRateLimit, asyncHandler(generateController));
roadmapRouter.get('/', asyncHandler(listController));
roadmapRouter.patch('/tasks/:taskId', asyncHandler(updateTaskController));
roadmapRouter.post('/:id/pause', asyncHandler(pauseController));
roadmapRouter.post('/:id/resume', asyncHandler(resumeController));
roadmapRouter.patch('/:id', asyncHandler(updateController));
roadmapRouter.get('/:id', asyncHandler(getController));