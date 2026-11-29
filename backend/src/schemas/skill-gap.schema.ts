import { z } from 'zod';

export const skillGapAnalyzeSchema = z.object({
  careerTitle: z.string().trim().min(1).max(160),
  careerSlug: z.string().trim().max(160).optional(),
  skills: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
  experienceLevel: z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']).nullable().optional(),
  additionalKnowledge: z.string().trim().max(2000).nullable().optional(),
}).strict();

export const skillGapRefreshSchema = z.object({
  skillGapId: z.string().uuid().optional(),
}).strict();

export const skillGapItemSchema = z.object({
  skillName: z.string().min(1).max(160),
  currentProficiency: z.number().int().min(0).max(5),
  requiredProficiency: z.number().int().min(0).max(5),
  gapLevel: z.enum(['STRONG', 'DEVELOPING', 'MISSING']),
  priority: z.enum(['HIGH', 'MEDIUM', 'LOW']),
  reason: z.string().min(1).max(1000),
  resources: z.array(z.string().max(300)).max(20),
});

export const skillGapOutputSchema = z.object({
  overallReadiness: z.number().int().min(0).max(100),
  summary: z.string().min(1).max(4000),
  gaps: z.array(skillGapItemSchema).min(1).max(50),
});

export const skillGapGenerationSchema = z.object({
  summary: z.string().min(30).max(3000),
  gaps: z.array(z.object({
    skillName: z.string().min(1).max(160),
    requiredProficiency: z.number().int().min(1).max(5),
    reason: z.string().min(30).max(1000),
    resources: z.array(z.string().min(8).max(300)).min(1).max(5),
  }).strict()).min(1).max(12),
}).strict();