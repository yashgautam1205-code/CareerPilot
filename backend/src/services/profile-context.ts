import { getPrismaClient } from '../config/database.js';
import { AppError } from '../utils/app-error.js';

function database() {
  const client = getPrismaClient();
  if (!client) throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Database is not configured.');
  return client;
}

export interface StudentProfileContext {
  summary: string;
  recordedSkills: Array<{ id: string; name: string; proficiency: number }>;
  technicalInterests: string[];
  careerInterests: string[];
  learningGoals: string[];
  targetCareer: string | null;
  experienceLevel: string | null;
  learningHoursPerWeek: number | null;
}

/**
 * Builds a compact, factual text summary of the student from real database
 * records. Used to ground AI prompts. Never fabricates data.
 */
export async function buildStudentProfileContext(userId: string): Promise<StudentProfileContext> {
  const client = database();
  const profile = await client.studentProfile.findUnique({
    where: { userId },
    select: {
      firstName: true,
      lastName: true,
      institution: true,
      degreeProgram: true,
      branch: true,
      educationLevel: true,
      semester: true,
      graduationYear: true,
      experienceLevel: true,
      targetCareer: true,
      learningHoursPerWeek: true,
      technicalInterests: true,
      skills: { select: { proficiency: true, skill: { select: { id: true, name: true } } } },
      careerInterests: { select: { careerPath: { select: { name: true } } } },
      learningGoals: { select: { title: true }, orderBy: { createdAt: 'desc' }, take: 5 },
    },
  });

  if (!profile) {
    throw new AppError(404, 'PROFILE_NOT_FOUND', 'Student profile was not found.');
  }

  const lines: string[] = [];
  if (profile.institution) lines.push(`Institution: ${profile.institution}`);
  if (profile.degreeProgram) lines.push(`Degree: ${profile.degreeProgram}`);
  if (profile.branch) lines.push(`Branch: ${profile.branch}`);
  if (profile.educationLevel) lines.push(`Education level: ${profile.educationLevel}`);
  if (profile.semester) lines.push(`Semester: ${profile.semester}`);
  if (profile.graduationYear) lines.push(`Graduation year: ${profile.graduationYear}`);
  if (profile.experienceLevel) lines.push(`Self-reported experience level: ${profile.experienceLevel}`);
  if (profile.targetCareer) lines.push(`Stated target career: ${profile.targetCareer}`);
  if (profile.learningHoursPerWeek) lines.push(`Available learning time: ${profile.learningHoursPerWeek} hours per week`);
  if (profile.technicalInterests.length) lines.push(`Technical interests: ${profile.technicalInterests.join(', ')}`);

  if (profile.skills.length) {
    lines.push(
      `Skills (0-5 proficiency): ${profile.skills
        .map((entry) => `${entry.skill.name}=${entry.proficiency}`)
        .join(', ')}`,
    );
  } else {
    lines.push('Skills: none recorded yet.');
  }

  if (profile.careerInterests.length) {
    lines.push(`Career interests: ${profile.careerInterests.map((entry) => entry.careerPath.name).join(', ')}`);
  }

  if (profile.learningGoals.length) {
    lines.push(`Learning goals: ${profile.learningGoals.map((goal) => goal.title).join('; ')}`);
  }

  return {
    summary: lines.join('\n'),
    recordedSkills: profile.skills.map((entry) => ({
      id: entry.skill.id,
      name: entry.skill.name,
      proficiency: entry.proficiency,
    })),
    technicalInterests: profile.technicalInterests,
    careerInterests: profile.careerInterests.map((entry) => entry.careerPath.name),
    learningGoals: profile.learningGoals.map((goal) => goal.title),
    targetCareer: profile.targetCareer,
    experienceLevel: profile.experienceLevel,
    learningHoursPerWeek: profile.learningHoursPerWeek,
  };
}

export async function buildStudentContext(userId: string): Promise<string> {
  return (await buildStudentProfileContext(userId)).summary;
}
