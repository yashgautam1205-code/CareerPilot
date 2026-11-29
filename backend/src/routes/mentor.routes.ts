import { Router } from 'express';
import {
  chatController,
  deleteController,
  getController,
  listController,
} from '../controllers/mentor.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { aiRateLimit } from '../middleware/rate-limit.js';
import { asyncHandler } from '../utils/async-handler.js';

export const mentorRouter = Router();

mentorRouter.use(requireAuth);

mentorRouter.post('/chat', aiRateLimit, asyncHandler(chatController));
mentorRouter.get('/conversations', asyncHandler(listController));
mentorRouter.get('/conversations/:id', asyncHandler(getController));
mentorRouter.delete('/conversations/:id', asyncHandler(deleteController));