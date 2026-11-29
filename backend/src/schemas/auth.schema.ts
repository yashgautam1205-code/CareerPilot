import { z } from 'zod';

const emailSchema = z.string().trim().email().max(320).transform((value) => value.toLowerCase());
const passwordSchema = z.string()
  .min(12, 'Password must be at least 12 characters.')
  .max(72, 'Password must not exceed 72 characters.')
  .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Password is too long.');

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  institution: z.string().trim().max(200).nullable().optional(),
  degreeProgram: z.string().trim().max(160).nullable().optional(),
  branch: z.string().trim().max(160).nullable().optional(),
  educationLevel: z.enum(['HIGH_SCHOOL', 'DIPLOMA', 'UNDERGRADUATE', 'POSTGRADUATE', 'DOCTORATE', 'OTHER']).nullable().optional(),
  semester: z.number().int().min(1).max(16).nullable().optional(),
  graduationYear: z.number().int().min(2000).max(2200).nullable().optional(),
  experienceLevel: z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']).nullable().optional(),
  targetCareer: z.string().trim().min(1).max(160).nullable().optional(),
  learningHoursPerWeek: z.number().int().min(1).max(60).nullable().optional(),
  technicalInterests: z.array(z.string().trim().min(1).max(80)).max(20)
    .refine((values) => new Set(values.map((value) => value.toLowerCase())).size === values.length,
      'Technical interests must be unique.')
    .optional(),
  skills: z.array(z.object({
    skillId: z.string().uuid(),
    proficiency: z.number().int().min(1).max(5),
  }).strict()).max(100)
    .refine((values) => new Set(values.map((value) => value.skillId)).size === values.length,
      'Skills must be unique.')
    .optional(),
  careerInterestIds: z.array(z.string().uuid()).max(20)
    .refine((values) => new Set(values).size === values.length, 'Duplicate career interests are not allowed.')
    .optional(),
}).strict();

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(72)
    .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Password is too long.'),
}).strict();
