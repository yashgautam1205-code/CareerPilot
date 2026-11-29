import { Router } from 'express';
import {
  currentUserController,
  loginController,
  logoutController,
  refreshController,
  registerController,
} from '../controllers/auth.controller.js';
import { requireAuth, requireTrustedOrigin } from '../middleware/auth.js';
import { authRateLimit } from '../middleware/rate-limit.js';
import { asyncHandler } from '../utils/async-handler.js';

export const authRouter = Router();

authRouter.post('/register', authRateLimit, asyncHandler(registerController));
authRouter.post('/login', authRateLimit, asyncHandler(loginController));
authRouter.post('/refresh', requireTrustedOrigin, asyncHandler(refreshController));
authRouter.post('/logout', requireTrustedOrigin, asyncHandler(logoutController));
authRouter.get('/me', requireAuth, asyncHandler(currentUserController));
