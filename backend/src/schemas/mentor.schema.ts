import { z } from 'zod';

export const mentorChatSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  conversationId: z.string().uuid().optional(),
}).strict();