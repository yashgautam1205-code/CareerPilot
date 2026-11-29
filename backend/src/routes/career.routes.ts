import { Router } from 'express';
import {
  compareCareersController,
  deleteInterestController,
  getRecommendationController,
  listInterestsController,
  listRecommendationsController,
  recommendCareersController,
  saveInterestController,
} from '../controllers/career.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { aiRateLimit } from '../middleware/rate-limit.js';
import { asyncHandler } from '../utils/async-handler.js';

export const careerRouter = Router();

careerRouter.use(requireAuth);

careerRouter.post('/recommendations', aiRateLimit, asyncHandler(recommendCareersController));
careerRouter.get('/recommendations', asyncHandler(listRecommendationsController));
careerRouter.post('/compare', asyncHandler(compareCareersController));

careerRouter.get('/interests', asyncHandler(listInterestsController));
careerRouter.post('/interests', asyncHandler(saveInterestController));
careerRouter.delete('/interests/:slug', asyncHandler(deleteInterestController));

careerRouter.get('/:careerId', asyncHandler(getRecommendationController));