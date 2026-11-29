import type { Request, Response } from 'express';
import { env } from '../config/env.js';
import { authenticatedUserId } from '../middleware/auth.js';
import { loginSchema, registerSchema } from '../schemas/auth.schema.js';
import {
  getCurrentUser,
  login,
  register,
  revokeRefreshSession,
  rotateRefreshSession,
} from '../services/auth.service.js';

const REFRESH_COOKIE = 'careerpilot_refresh';
const REFRESH_COOKIE_MAX_AGE = 30 * 24 * 60 * 60 * 1000;

function refreshCookieOptions() {
  return {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: 'lax' as const,
    path: '/api/v1/auth',
    maxAge: REFRESH_COOKIE_MAX_AGE,
  };
}

function setRefreshCookie(res: Response, token: string): void {
  res.cookie(REFRESH_COOKIE, token, refreshCookieOptions());
}

function clearRefreshCookie(res: Response): void {
  const { maxAge: _maxAge, ...options } = refreshCookieOptions();
  res.clearCookie(REFRESH_COOKIE, options);
}

function sendSession(
  res: Response,
  result: Awaited<ReturnType<typeof login>>,
  message: string,
  status = 200,
): void {
  setRefreshCookie(res, result.refreshToken);
  res.status(status).json({
    success: true,
    message,
    data: {
      accessToken: result.accessToken,
      user: result.user,
    },
  });
}

export async function registerController(req: Request, res: Response): Promise<void> {
  const input = registerSchema.parse(req.body);
  const result = await register(input);
  sendSession(res, result, 'Account created successfully.', 201);
}

export async function loginController(req: Request, res: Response): Promise<void> {
  const input = loginSchema.parse(req.body);
  const result = await login(input);
  sendSession(res, result, 'Signed in successfully.');
}

export async function refreshController(req: Request, res: Response): Promise<void> {
  const result = await rotateRefreshSession(req.cookies?.[REFRESH_COOKIE]);
  sendSession(res, result, 'Session refreshed.');
}

export async function logoutController(req: Request, res: Response): Promise<void> {
  await revokeRefreshSession(req.cookies?.[REFRESH_COOKIE]);
  clearRefreshCookie(res);
  res.json({
    success: true,
    message: 'Signed out successfully.',
    data: { loggedOut: true },
  });
}

export async function currentUserController(req: Request, res: Response): Promise<void> {
  const user = await getCurrentUser(authenticatedUserId(req));
  res.json({ success: true, message: 'Current user loaded.', data: { user } });
}
