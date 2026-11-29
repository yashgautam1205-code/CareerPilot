import type { Prisma } from '@prisma/client';
import { getPrismaClient } from '../config/database.js';
import { AppError } from '../utils/app-error.js';
import { generateStructured } from './ai-provider.js';
import { buildStudentContext } from './profile-context.js';
import {
  INTERVIEW_CATEGORIES,
  interviewEvaluationGenerationSchema,
  interviewEvaluationOutputSchema,
  interviewQuestionsOutputSchema,
  type interviewStartSchema,
} from '../schemas/interview.schema.js';
import type { z } from 'zod';

function database() {
  const client = getPrismaClient();
  if (!client) throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Database is not configured.');
  return client;
}

type StartInput = z.infer<typeof interviewStartSchema>;

function mockQuestions(input: StartInput) {
  return {
    questions: Array.from({ length: input.questionCount }).map((_, index) => ({
      prompt: `Sample ${input.category} interview question ${index + 1}?`,
      category: input.category,
      difficulty: input.difficulty,
    })),
  };
}

export function listInterviewCategories() {
  return INTERVIEW_CATEGORIES;
}

export async function startInterview(userId: string, input: StartInput, signal?: AbortSignal) {
  const studentContext = await buildStudentContext(userId);
  const output = await generateStructured({
    task: 'interview-questions',
    system: 'You are an interview coach. Create clear, distinct, role-specific questions appropriate to the requested difficulty. Do not include answers or grading hints.',
    prompt: [
      `Create exactly ${input.questionCount} ${input.difficulty} interview questions for category "${input.category}".`,
      'Use the exact category and difficulty values in every item. Questions should test distinct, relevant competencies.',
      'Use the student context to choose appropriate examples and calibrate expected prerequisites. Do not assume skills or experience not recorded below.',
      `Student context:\n${studentContext}`,
    ].join('\n'),
    schema: interviewQuestionsOutputSchema,
    mock: () => mockQuestions(input),
    numPredict: Math.min(1000, 100 + input.questionCount * 90),
    timeoutMs: Math.min(240_000, 90_000 + input.questionCount * 15_000),
    signal,
  });
  if (
    output.questions.length !== input.questionCount
    || output.questions.some((question) =>
      question.category !== input.category
      || question.difficulty !== input.difficulty
      || question.prompt.trim().length < 20,
    )
    || new Set(output.questions.map((question) => question.prompt.trim().toLowerCase())).size !== output.questions.length
  ) {
    throw new AppError(502, 'AI_INVALID_RESPONSE', 'The local AI generated incomplete or inconsistent interview questions. Please retry.');
  }

  const session = await database().interviewSession.create({
    data: {
      userId,
      category: input.category,
      difficulty: input.difficulty,
      questions: {
        create: output.questions.map((question, index) => ({
          prompt: question.prompt,
          category: question.category,
          difficulty: question.difficulty,
          order: index,
        })),
      },
    },
    include: { questions: { orderBy: { order: 'asc' } } },
  });

  return session;
}

export async function submitAnswer(userId: string, sessionId: string, questionId: string, answer: string) {
  const client = database();
  const session = await client.interviewSession.findFirst({ where: { id: sessionId, userId } });
  if (!session) throw new AppError(404, 'SESSION_NOT_FOUND', 'Interview session was not found.');
  if (session.status !== 'IN_PROGRESS') {
    throw new AppError(409, 'SESSION_ALREADY_COMPLETED', 'This interview session is already completed.');
  }
  const question = await client.interviewQuestion.findFirst({ where: { id: questionId, sessionId } });
  if (!question) throw new AppError(404, 'QUESTION_NOT_FOUND', 'Question was not found in this session.');

  return client.interviewAnswer.upsert({
    where: { sessionId_questionId: { sessionId, questionId } },
    update: { answer },
    create: { sessionId, questionId, answer },
  });
}

export async function evaluateInterview(userId: string, sessionId: string, signal?: AbortSignal) {
  const client = database();
  const session = await client.interviewSession.findFirst({
    where: { id: sessionId, userId },
    include: { questions: { orderBy: { order: 'asc' } }, answers: true },
  });
  if (!session) throw new AppError(404, 'SESSION_NOT_FOUND', 'Interview session was not found.');

  const answered = session.answers.filter((answer) => answer.answer.trim().length > 0);
  if (!answered.length) throw new AppError(400, 'NO_ANSWERS', 'Submit at least one answer before evaluating.');

  const qa = session.questions
    .map((question) => {
      const answer = session.answers.find((entry) => entry.questionId === question.id);
      return answer ? `Q: ${question.prompt}\nA: ${answer.answer}` : null;
    })
    .filter(Boolean)
    .join('\n\n');

  if (qa.length > 3200) {
    throw new AppError(413, 'AI_INPUT_TOO_LARGE', 'These answers are too long to evaluate together. Shorten the answers and retry.');
  }

  const draft = await generateStructured({
    task: 'interview-evaluation',
    system: 'You are a fair interview evaluator. Score only evidence in the submitted answers, not presumed ability. Use the same rubric consistently and give specific, actionable feedback. Do not guarantee employability.',
    prompt: [
      `Evaluate these interview answers for category ${session.category} (${session.difficulty}).`,
      'For each answer, rate technicalAccuracy, clarity, problemSolving, communication, and completeness from 0 to 100. A score of 0 means no relevant evidence; 100 means a complete, accurate, clearly explained answer.',
      'Give at least one evidence-based strength and one concrete improvement. Keep the improvedAnswer concise and accurate.',
      'Use each exact questionId once. Do not generate an overall score; the server computes it as the rounded mean of the five rubric dimensions.',
      qa,
    ].join('\n'),
    schema: interviewEvaluationGenerationSchema,
    mock: () => ({
      evaluations: answered.map((answer) => ({
        questionId: answer.questionId,
        technicalAccuracy: 70,
        clarity: 70,
        problemSolving: 70,
        communication: 70,
        completeness: 70,
        strengths: ['Clear structure'],
        improvements: ['Add a concrete example'],
        improvedAnswer: 'A stronger answer would include a concrete example and a clear conclusion.',
      })),
    }),
    numPredict: Math.min(1000, 150 + answered.length * 80),
    timeoutMs: Math.min(240_000, 90_000 + answered.length * 15_000),
    signal,
  });

  const expectedQuestionIds = new Set(answered.map((answer) => answer.questionId));
  const seenQuestionIds = new Set<string>();
  const evaluations = draft.evaluations.map((evaluation) => {
    if (!expectedQuestionIds.has(evaluation.questionId) || seenQuestionIds.has(evaluation.questionId)) {
      throw new AppError(502, 'AI_INVALID_RESPONSE', 'The local AI evaluated an unknown or duplicate interview question.');
    }
    seenQuestionIds.add(evaluation.questionId);
    const score = Math.round((
      evaluation.technicalAccuracy
      + evaluation.clarity
      + evaluation.problemSolving
      + evaluation.communication
      + evaluation.completeness
    ) / 5);
    return { ...evaluation, score };
  });
  if (seenQuestionIds.size !== expectedQuestionIds.size) {
    throw new AppError(502, 'AI_INVALID_RESPONSE', 'The local AI omitted one or more interview answers.');
  }
  const output = interviewEvaluationOutputSchema.safeParse({ evaluations });
  if (!output.success) {
    throw new AppError(502, 'AI_INVALID_RESPONSE', 'The local AI evaluation did not match the required format.');
  }

  await client.$transaction(async (transaction) => {
    for (const evaluation of output.data.evaluations) {
      const { questionId, ...rest } = evaluation;
      await transaction.interviewAnswer.updateMany({
        where: { sessionId, questionId },
        data: { score: rest.score, feedback: rest as unknown as Prisma.InputJsonValue },
      });
    }
    await transaction.interviewSession.update({
      where: { id: session.id },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });
  });

  return client.interviewSession.findFirst({
    where: { id: session.id, userId },
    include: { questions: { orderBy: { order: 'asc' } }, answers: true },
  });
}

export async function listInterviewHistory(userId: string) {
  return database().interviewSession.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    include: { questions: { orderBy: { order: 'asc' } }, answers: true },
  });
}

export async function getInterview(userId: string, id: string) {
  const session = await database().interviewSession.findFirst({
    where: { id, userId },
    include: { questions: { orderBy: { order: 'asc' } }, answers: true },
  });
  if (!session) throw new AppError(404, 'SESSION_NOT_FOUND', 'Interview session was not found.');
  return session;
}
