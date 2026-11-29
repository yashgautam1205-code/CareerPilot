import { z } from 'zod';

const difficulty = z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']);

export const assessmentGenerateSchema = z.object({
  category: z.string().trim().min(1).max(120),
  topic: z.string().trim().max(160).optional(),
  difficulty,
  questionCount: z.number().int().min(3).max(10).default(5),
}).strict();

export const assessmentSubmitSchema = z.object({
  answers: z.array(z.object({
    questionId: z.string().uuid(),
    option: z.string().trim().min(1).max(8),
  })).min(1).max(50),
}).strict();

export const assessmentQuestionOutputSchema = z.object({
  prompt: z.string().min(1).max(2000),
  options: z.array(z.object({ key: z.string().max(8), text: z.string().max(500) })).length(4),
  correctOption: z.string().max(8),
  topic: z.string().min(1).max(160),
  difficulty,
});

export const assessmentQuestionsOutputSchema = z.object({
  questions: z.array(assessmentQuestionOutputSchema).min(1).max(10),
});

export const ASSESSMENT_CATEGORIES = [
  'Programming fundamentals',
  'Data structures and algorithms',
  'Web development',
  'Database management',
  'Computer science fundamentals',
  'AI and machine learning',
  'Cybersecurity',
  'Cloud and DevOps',
] as const;