import { z } from 'zod';

export const careerRecommendSchema = z.object({
  interests: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  preferredIndustries: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  goal: z.string().trim().max(500).optional(),
  educationLevel: z.enum(['HIGH_SCHOOL', 'DIPLOMA', 'UNDERGRADUATE', 'POSTGRADUATE', 'DOCTORATE', 'OTHER']).nullable().optional(),
  degreeProgram: z.string().trim().max(160).nullable().optional(),
  branch: z.string().trim().max(160).nullable().optional(),
  academicYear: z.string().trim().max(40).nullable().optional(),
  skills: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
}).strict();

export const careerCompareSchema = z.object({
  careerSlugs: z.array(z.string().trim().min(1).max(160)).min(2).max(4)
    .refine((values) => new Set(values).size === values.length, 'Career slugs must be unique.'),
}).strict();

export const savedCareerSchema = z.object({
  careerTitle: z.string().trim().min(1).max(160),
  careerSlug: z.string().trim().min(1).max(160),
}).strict();

export const careerRecommendationOutputSchema = z.object({
  careerTitle: z.string().min(1).max(160),
  careerSlug: z.string().min(1).max(160),
  description: z.string().min(1).max(2000),
  whySuits: z.string().min(1).max(2000),
  compatibilityScore: z.number().int().min(0).max(100),
  requiredTechnicalSkills: z.array(z.string().max(120)).max(30),
  requiredSoftSkills: z.array(z.string().max(120)).max(30),
  industryOpportunities: z.array(z.string().max(200)).max(30),
  learningDirection: z.string().min(1).max(2000),
  nextSteps: z.array(z.string().max(300)).max(20),
});

export const careerRecommendationListOutputSchema = z.object({
  recommendations: z.array(careerRecommendationOutputSchema).min(1).max(10),
});

export const careerRecommendationGenerationSchema = z.object({
  recommendations: z.array(z.object({
    careerSlug: z.string().min(1).max(160),
    requiredSoftSkills: z.array(z.string().min(1).max(120)).min(1).max(10),
    industryOpportunities: z.array(z.string().min(1).max(200)).min(1).max(8),
    learningDirection: z.string().min(40).max(2000),
    nextSteps: z.array(z.string().min(12).max(300)).min(2).max(6),
  }).strict()).min(1).max(10),
}).strict();