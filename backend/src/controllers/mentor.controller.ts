import type { Request, Response } from 'express';
import { param } from '../utils/param.js';
import { authenticatedUserId } from '../middleware/auth.js';
import { requestAbortSignal } from '../utils/request-signal.js';
import { mentorChatSchema } from '../schemas/mentor.schema.js';
import { chat, deleteConversation, getConversation, listConversations } from '../services/mentor.service.js';

export async function chatController(req: Request, res: Response): Promise<void> {
  const input = mentorChatSchema.parse(req.body);
  const result = await chat(authenticatedUserId(req), input, requestAbortSignal(req, res));
  res.status(201).json({ success: true, message: 'Mentor replied.', data: result });
}

export async function listController(req: Request, res: Response): Promise<void> {
  const conversations = await listConversations(authenticatedUserId(req));
  res.json({ success: true, message: 'Conversations loaded.', data: { conversations } });
}

export async function getController(req: Request, res: Response): Promise<void> {
  const conversation = await getConversation(authenticatedUserId(req), param(req, 'id'));
  res.json({ success: true, message: 'Conversation loaded.', data: { conversation } });
}

export async function deleteController(req: Request, res: Response): Promise<void> {
  await deleteConversation(authenticatedUserId(req), param(req, 'id'));
  res.json({ success: true, message: 'Conversation deleted.', data: { deleted: true } });
}