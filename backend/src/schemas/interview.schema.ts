import { z } from 'zod';

const difficulty = z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']);

export const interviewStartSchema = z.object({
  category: z.string().trim().min(1).max(120),
  difficulty,
  questionCount: z.number().int().min(1).max(10).default(5),
}).strict();

export const interviewAnswerSchema = z.object({
  questionId: z.string().uuid(),
  answer: z.string().trim().min(1).max(5000),
}).strict();

export const interviewQuestionOutputSchema = z.object({
  prompt: z.string().min(1).max(2000),
  category: z.string().min(1).max(120),
  difficulty,
});

export const interviewQuestionsOutputSchema = z.object({
  questions: z.array(interviewQuestionOutputSchema).min(1).max(10),
});

export const interviewEvaluationItemSchema = z.object({
  questionId: z.string().uuid(),
  score: z.number().int().min(0).max(100),
  technicalAccuracy: z.number().int().min(0).max(100),
  clarity: z.number().int().min(0).max(100),
  problemSolving: z.number().int().min(0).max(100),
  communication: z.number().int().min(0).max(100),
  completeness: z.number().int().min(0).max(100),
  strengths: z.array(z.string().max(300)).max(20),
  improvements: z.array(z.string().max(300)).max(20),
  improvedAnswer: z.string().max(4000),
});

export const interviewEvaluationOutputSchema = z.object({
  evaluations: z.array(interviewEvaluationItemSchema).min(1).max(10),
});

export const interviewEvaluationGenerationSchema = z.object({
  evaluations: z.array(interviewEvaluationItemSchema.omit({ score: true }).extend({
    strengths: z.array(z.string().min(8).max(300)).min(1).max(10),
    improvements: z.array(z.string().min(8).max(300)).min(1).max(10),
    improvedAnswer: z.string().min(40).max(4000),
  }).strict()).min(1).max(10),
}).strict();

export const INTERVIEW_CATEGORIES = [
  'Programming',
  'DSA',
  'DBMS',
  'Operating systems',
  'Computer networks',
  'Web development',
  'AI/ML',
  'Cybersecurity',
  'HR and behavioural interviews',
] as const;