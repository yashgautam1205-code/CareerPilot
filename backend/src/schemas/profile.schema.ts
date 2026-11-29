import { z } from 'zod';

const nullableText = (max: number) => z.string().trim().max(max).nullable().optional();
const uuidList = (max: number) => z.array(z.string().uuid()).max(max)
  .refine((values) => new Set(values).size === values.length, 'Duplicate values are not allowed.');

export const profileUpdateSchema = z.object({
  firstName: z.string().trim().min(1).max(100).optional(),
  lastName: z.string().trim().min(1).max(100).optional(),
  institution: nullableText(200),
  degreeProgram: nullableText(160),
  branch: nullableText(160),
  educationLevel: z.enum(['HIGH_SCHOOL', 'DIPLOMA', 'UNDERGRADUATE', 'POSTGRADUATE', 'DOCTORATE', 'OTHER']).nullable().optional(),
  semester: z.number().int().min(1).max(16).nullable().optional(),
  graduationYear: z.number().int().min(2000).max(2200).nullable().optional(),
  experienceLevel: z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']).nullable().optional(),
  targetCareer: nullableText(160),
  learningHoursPerWeek: z.number().int().min(1).max(60).nullable().optional(),
  technicalInterests: z.array(z.string().trim().min(1).max(80)).max(20)
    .refine((values) => new Set(values.map((value) => value.toLowerCase())).size === values.length,
      'Technical interests must be unique.')
    .optional(),
  skills: z.array(z.object({
    skillId: z.string().uuid(),
    proficiency: z.number().int().min(0).max(5),
  }).strict()).max(100)
    .refine((values) => new Set(values.map((value) => value.skillId)).size === values.length,
      'Skills must be unique.')
    .optional(),
  careerInterestIds: uuidList(20).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one profile field is required.');

export const learningGoalCreateSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(1000).nullable().optional(),
  targetDate: z.string().date().nullable().optional(),
}).strict();

export const learningGoalUpdateSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  targetDate: z.string().date().nullable().optional(),
  status: z.enum(['ACTIVE', 'COMPLETED', 'PAUSED']).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'At least one goal field is required.');
