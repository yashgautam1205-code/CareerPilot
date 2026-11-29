import { z } from 'zod';

export const projectRecommendSchema = z.object({
  careerTitle: z.string().trim().min(1).max(160),
  difficulty: z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']),
  count: z.number().int().min(1).max(5).default(3),
}).strict();

export const projectProgressSchema = z.object({
  progress: z.number().int().min(0).max(100),
  milestone: z.string().trim().max(300).optional(),
}).strict();

export const projectOutputSchema = z.object({
  title: z.string().min(1).max(200),
  category: z.string().min(1).max(120),
  difficulty: z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']),
  description: z.string().min(1).max(2000),
  problemStatement: z.string().min(1).max(2000),
  skillsRequired: z.array(z.string().min(1).max(120)).min(1).max(30),
  technologies: z.array(z.string().min(1).max(120)).min(1).max(30),
  learningObjectives: z.array(z.string().min(12).max(300)).min(1).max(20),
  features: z.array(z.string().min(8).max(300)).min(1).max(30),
  milestones: z.array(z.string().min(8).max(300)).min(1).max(20),
  duration: z.string().min(1).max(120),
  outcome: z.string().min(1).max(1000),
  evaluationCriteria: z.array(z.string().min(8).max(300)).min(1).max(20),
});

export const projectListOutputSchema = z.object({
  projects: z.array(projectOutputSchema).min(1).max(5),
});