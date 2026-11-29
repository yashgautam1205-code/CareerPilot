import { z } from 'zod';

export const roadmapGenerateSchema = z.object({
  careerTitle: z.string().trim().min(1).max(160),
  durationWeeks: z.number().int().min(1).max(52),
  studyHoursPerWeek: z.number().int().min(1).max(60).optional(),
  skills: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
}).strict();

export const roadmapUpdateSchema = z.object({
  status: z.enum(['ACTIVE', 'PAUSED', 'COMPLETED']).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one field is required.');

export const roadmapTaskUpdateSchema = z.object({
  status: z.enum(['PENDING', 'DONE']),
}).strict();

const taskType = z.enum(['LEARN', 'PRACTICE', 'BUILD', 'REVISE', 'EVALUATE']);

export const roadmapTaskOutputSchema = z.object({
  week: z.number().int().min(1).max(52),
  title: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  type: taskType,
  skill: z.string().max(160).optional(),
  isMilestone: z.boolean().default(false),
});

export const roadmapOutputSchema = z.object({
  tasks: z.array(roadmapTaskOutputSchema).min(1).max(200),
});