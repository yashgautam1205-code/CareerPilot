import type { Request, Response } from 'express';
import { param } from '../utils/param.js';
import { authenticatedUserId } from '../middleware/auth.js';
import { requestAbortSignal } from '../utils/request-signal.js';
import { careerCompareSchema, careerRecommendSchema, savedCareerSchema } from '../schemas/career.schema.js';
import {
  compareCareers,
  generateCareerRecommendations,
  getCareerRecommendation,
  listCareerRecommendations,
  listSavedCareers,
  removeSavedCareer,
  saveCareerInterest,
} from '../services/career.service.js';

export async function recommendCareersController(req: Request, res: Response): Promise<void> {
  const input = careerRecommendSchema.parse(req.body ?? {});
  const recommendations = await generateCareerRecommendations(authenticatedUserId(req), input, requestAbortSignal(req, res));
  res.status(201).json({ success: true, message: 'Career recommendations generated.', data: { recommendations } });
}

export async function listRecommendationsController(req: Request, res: Response): Promise<void> {
  const recommendations = await listCareerRecommendations(authenticatedUserId(req));
  res.json({ success: true, message: 'Career recommendations loaded.', data: { recommendations } });
}

export async function getRecommendationController(req: Request, res: Response): Promise<void> {
  const recommendation = await getCareerRecommendation(authenticatedUserId(req), param(req, 'careerId'));
  res.json({ success: true, message: 'Career recommendation loaded.', data: { recommendation } });
}

export async function compareCareersController(req: Request, res: Response): Promise<void> {
  const input = careerCompareSchema.parse(req.body);
  const recommendations = await compareCareers(authenticatedUserId(req), input.careerSlugs);
  res.json({ success: true, message: 'Career comparison ready.', data: { recommendations } });
}

export async function saveInterestController(req: Request, res: Response): Promise<void> {
  const input = savedCareerSchema.parse(req.body);
  const saved = await saveCareerInterest(authenticatedUserId(req), input);
  res.status(201).json({ success: true, message: 'Career interest saved.', data: { interest: saved } });
}

export async function listInterestsController(req: Request, res: Response): Promise<void> {
  const interests = await listSavedCareers(authenticatedUserId(req));
  res.json({ success: true, message: 'Saved careers loaded.', data: { interests } });
}

export async function deleteInterestController(req: Request, res: Response): Promise<void> {
  await removeSavedCareer(authenticatedUserId(req), param(req, 'slug'));
  res.json({ success: true, message: 'Career interest removed.', data: { removed: true } });
}