import { Router } from 'express';
import {
  createLearningGoalController,
  deleteLearningGoalController,
  getProfileController,
  listCareerPathsController,
  listSkillsController,
  updateLearningGoalController,
  updateProfileController,
} from '../controllers/profile.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../utils/async-handler.js';

export const profileRouter = Router();

profileRouter.get('/skills', asyncHandler(listSkillsController));
profileRouter.get('/career-paths', asyncHandler(listCareerPathsController));

profileRouter.get('/profile', requireAuth, asyncHandler(getProfileController));
profileRouter.patch('/profile', requireAuth, asyncHandler(updateProfileController));
profileRouter.post('/profile/learning-goals', requireAuth, asyncHandler(createLearningGoalController));
profileRouter.patch('/profile/learning-goals/:goalId', requireAuth, asyncHandler(updateLearningGoalController));
profileRouter.delete('/profile/learning-goals/:goalId', requireAuth, asyncHandler(deleteLearningGoalController));
