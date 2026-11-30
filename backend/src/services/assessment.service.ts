import type { AssessmentDifficulty, Prisma } from '@prisma/client';
import { getPrismaClient } from '../config/database.js';
import { AppError } from '../utils/app-error.js';
import { generateStructured } from './gemini.js';
import { recordActivity, refreshAchievements } from './activity.service.js';
import { ASSESSMENT_CATEGORIES, assessmentQuestionsOutputSchema, type assessmentGenerateSchema } from '../schemas/assessment.schema.js';
import type { z } from 'zod';

function database() {
  const client = getPrismaClient();
  if (!client) throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Database is not configured.');
  return client;
}

type GenerateInput = z.infer<typeof assessmentGenerateSchema>;
type GeneratedQuestion = z.infer<typeof assessmentQuestionsOutputSchema>['questions'][number];

function publicQuestion<T extends { id: string; prompt: string; options: unknown; topic: string; difficulty: AssessmentDifficulty; order: number }>(question: T) {
  const { correctOption: _correct, ...rest } = question as T & { correctOption: string };
  return rest;
}

function mockQuestions(input: GenerateInput): GeneratedQuestion[] {
  return Array.from({ length: input.questionCount }).map((_, index) => ({
    prompt: `Sample ${input.category} question ${index + 1}?`,
    options: [
      { key: 'A', text: 'Option A' },
      { key: 'B', text: 'Option B' },
      { key: 'C', text: 'Option C' },
      { key: 'D', text: 'Option D' },
    ],
    correctOption: 'A',
    topic: input.topic ?? input.category,
    difficulty: input.difficulty,
  }));
}

export function listAssessmentCategories() {
  return ASSESSMENT_CATEGORIES;
}

export async function generateAssessment(userId: string, input: GenerateInput, signal?: AbortSignal) {
  const output = await generateStructured({
    task: 'assessment-questions',
    system: 'You are an assessment author. Write original, unambiguous questions at the requested difficulty. Each question must have four distinct options and exactly one defensible correct answer. Avoid trivia and unsupported facts.',
    prompt: [
      `Create exactly ${input.questionCount} multiple-choice questions.`,
      `Category: ${input.category}.`,
      input.topic ? `Topic: ${input.topic}.` : '',
      `Difficulty: ${input.difficulty}; use this exact value in every question.`,
      `Use exactly one correct option per question and set correctOption to one of that question's option keys.`,
      'Use distinct option keys A, B, C and D. Make distractors plausible but clearly incorrect.',
      'Keep each question focused and concise. Keep option text brief; do not include explanations or rationales.',
    ].filter(Boolean).join('\n'),
    schema: assessmentQuestionsOutputSchema,
    mock: () => ({ questions: mockQuestions(input) }),
    numPredict: Math.min(1350, 100 + input.questionCount * 125),
    timeoutMs: Math.min(240_000, 90_000 + input.questionCount * 15_000),
    signal,
  });
  if (output.questions.length !== input.questionCount) {
    throw new AppError(502, 'AI_INVALID_RESPONSE', 'Gemini generated an incomplete assessment. Please retry.');
  }
  for (const question of output.questions) {
    const optionKeys = question.options.map((option) => option.key);
    if (
      question.difficulty !== input.difficulty
      || optionKeys.length !== new Set(optionKeys).size
      || optionKeys.length !== 4
      || !optionKeys.includes(question.correctOption)
      || question.prompt.trim().length < 20
    ) {
      throw new AppError(502, 'AI_INVALID_RESPONSE', 'Gemini generated an invalid assessment question. Please retry.');
    }
    question.topic = input.topic ?? input.category;
  }

  const client = database();
  const assessment = await client.assessment.create({
    data: {
      userId,
      category: input.category,
      topic: input.topic ?? null,
      difficulty: input.difficulty,
      questions: {
        create: output.questions.map((question, index) => ({
          prompt: question.prompt,
          options: question.options as unknown as Prisma.InputJsonValue,
          correctOption: question.correctOption,
          topic: question.topic,
          difficulty: question.difficulty,
          order: index,
        })),
      },
    },
    include: { questions: { orderBy: { order: 'asc' } } },
  });

  return {
    id: assessment.id,
    category: assessment.category,
    topic: assessment.topic,
    difficulty: assessment.difficulty,
    status: assessment.status,
    questions: assessment.questions.map(publicQuestion),
  };
}

export async function getAssessment(userId: string, id: string) {
  const assessment = await database().assessment.findFirst({
    where: { id, userId },
    include: { questions: { orderBy: { order: 'asc' } }, result: true },
  });
  if (!assessment) throw new AppError(404, 'ASSESSMENT_NOT_FOUND', 'Assessment was not found.');
  return {
    id: assessment.id,
    category: assessment.category,
    topic: assessment.topic,
    difficulty: assessment.difficulty,
    status: assessment.status,
    createdAt: assessment.createdAt,
    questions: assessment.questions.map(publicQuestion),
    result: assessment.result,
  };
}

interface TopicStat { correct: number; total: number }

function buildPerformance(stats: Record<string, TopicStat>) {
  return Object.entries(stats).map(([key, value]) => ({
    key,
    correct: value.correct,
    total: value.total,
    percentage: value.total ? Math.round((value.correct / value.total) * 100) : 0,
  }));
}

export async function submitAssessment(
  userId: string,
  id: string,
  answers: { questionId: string; option: string }[],
) {
  const client = database();
  const assessment = await client.assessment.findFirst({
    where: { id, userId },
    include: { questions: true },
  });
  if (!assessment) throw new AppError(404, 'ASSESSMENT_NOT_FOUND', 'Assessment was not found.');
  if (assessment.status !== 'IN_PROGRESS') {
    throw new AppError(409, 'ASSESSMENT_ALREADY_COMPLETED', 'This assessment has already been submitted.');
  }

  const questionIds = new Set(assessment.questions.map((question) => question.id));
  if (answers.some((answer) => !questionIds.has(answer.questionId))) {
    throw new AppError(400, 'INVALID_ANSWER_REFERENCE', 'One or more answers reference unknown questions.');
  }

  const topicStats: Record<string, TopicStat> = {};
  const difficultyStats: Record<string, TopicStat> = {};
  let correct = 0;

  for (const question of assessment.questions) {
    const answer = answers.find((entry) => entry.questionId === question.id);
    const isCorrect = answer?.option === question.correctOption;
    if (isCorrect) correct += 1;
    topicStats[question.topic] ??= { correct: 0, total: 0 };
    topicStats[question.topic].total += 1;
    if (isCorrect) topicStats[question.topic].correct += 1;
    difficultyStats[question.difficulty] ??= { correct: 0, total: 0 };
    difficultyStats[question.difficulty].total += 1;
    if (isCorrect) difficultyStats[question.difficulty].correct += 1;
  }

  const total = assessment.questions.length;
  const score = total ? Math.round((correct / total) * 100) : 0;
  const incorrect = total - correct;
  const topicPerformance = buildPerformance(topicStats);
  const difficultyPerformance = buildPerformance(difficultyStats);
  const strengths = topicPerformance.filter((entry) => entry.percentage >= 70).map((entry) => entry.key);
  const improvements = topicPerformance.filter((entry) => entry.percentage < 70).map((entry) => entry.key);

  const result = await client.$transaction(async (transaction) => {
    const created = await transaction.assessmentResult.create({
      data: {
        assessmentId: assessment.id,
        userId,
        score,
        totalQuestions: total,
        correctCount: correct,
        incorrectCount: incorrect,
        topicPerformance: topicPerformance as unknown as Prisma.InputJsonValue,
        difficultyPerformance: difficultyPerformance as unknown as Prisma.InputJsonValue,
        strengths,
        improvements,
      },
    });
    await transaction.assessment.update({
      where: { id: assessment.id },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });
    return created;
  });

  await recordActivity(userId, 'ASSESSMENT_COMPLETED', `Completed ${assessment.category} assessment (${score}%).`, {
    assessmentId: assessment.id,
    score,
  });
  await refreshAchievements(userId);
  return result;
}

export async function listAssessmentHistory(userId: string) {
  return database().assessmentResult.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
}

export async function getAssessmentResult(userId: string, resultId: string) {
  const result = await database().assessmentResult.findFirst({ where: { id: resultId, userId } });
  if (!result) throw new AppError(404, 'RESULT_NOT_FOUND', 'Assessment result was not found.');
  return result;
}