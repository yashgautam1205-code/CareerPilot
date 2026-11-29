import { getPrismaClient } from '../config/database.js';
import { AppError } from '../utils/app-error.js';
import { generateText } from './ai-provider.js';
import { buildStudentContext } from './profile-context.js';
import type { mentorChatSchema } from '../schemas/mentor.schema.js';
import type { z } from 'zod';

function database() {
  const client = getPrismaClient();
  if (!client) throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Database is not configured.');
  return client;
}

type ChatInput = z.infer<typeof mentorChatSchema>;
const MAX_HISTORY_CHARS = 1800;

function recentConversationHistory(
  messages: Array<{ role: 'USER' | 'ASSISTANT'; content: string }>,
): string {
  const recent = messages.slice(-8).map((message) =>
    `${message.role === 'USER' ? 'Student' : 'Mentor'}: ${message.content}`,
  );
  return recent.join('\n').slice(-MAX_HISTORY_CHARS);
}

export async function chat(userId: string, input: ChatInput, signal?: AbortSignal) {
  const client = database();

  let conversation: {
    id: string;
    messages: Array<{ role: 'USER' | 'ASSISTANT'; content: string }>;
  } | null = null;
  if (input.conversationId) {
    const existing = await client.mentorConversation.findFirst({
      where: { id: input.conversationId, userId },
      include: { messages: { orderBy: { createdAt: 'asc' }, take: 20 } },
    });
    if (!existing) throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Conversation was not found.');
    conversation = existing;
  }

  const context = await buildStudentContext(userId);
  const history = recentConversationHistory(conversation?.messages ?? []);

  const reply = await generateText({
    task: 'mentor-chat',
    system: 'You are CareerPilot mentor, a supportive career guide. Use only the supplied student profile and recent conversation. Do not claim unrecorded qualifications, promise outcomes, or invent progress. Answer naturally in 2-5 concise paragraphs, roughly 80-180 words. Address the question directly, end with a complete final sentence, and stop; offer one concise follow-up question only when it would help.',
    prompt: [
      'Student context:',
      context,
      history ? `Recent conversation (older turns may be omitted):\n${history}` : '',
      `Student: ${input.message}`,
    ].filter(Boolean).join('\n\n'),
    mock: () => `Mock mentor reply to: ${input.message.slice(0, 80)}`,
    numPredict: 320,
    timeoutMs: 110_000,
    signal,
  });
  if (reply.length < 20 || reply.length > 3000) {
    throw new AppError(502, 'AI_INVALID_RESPONSE', 'The local AI returned an incomplete mentor response. Please retry.');
  }

  const conversationId = await client.$transaction(async (transaction) => {
    const target = conversation ?? await transaction.mentorConversation.create({
      data: { userId, title: input.message.slice(0, 60) },
    });
    await transaction.mentorMessage.createMany({
      data: [
        { conversationId: target.id, role: 'USER', content: input.message },
        { conversationId: target.id, role: 'ASSISTANT', content: reply },
      ],
    });
    await transaction.mentorConversation.update({
      where: { id: target.id },
      data: { updatedAt: new Date() },
    });
    return target.id;
  });

  return { conversationId, reply };
}

export async function listConversations(userId: string) {
  return database().mentorConversation.findMany({
    where: { userId },
    orderBy: { updatedAt: 'desc' },
    select: { id: true, title: true, createdAt: true, updatedAt: true },
  });
}

export async function getConversation(userId: string, id: string) {
  const conversation = await database().mentorConversation.findFirst({
    where: { id, userId },
    include: { messages: { orderBy: { createdAt: 'asc' } } },
  });
  if (!conversation) throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Conversation was not found.');
  return conversation;
}

export async function deleteConversation(userId: string, id: string) {
  const result = await database().mentorConversation.deleteMany({ where: { id, userId } });
  if (!result.count) throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Conversation was not found.');
}