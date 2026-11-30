import { rateLimit } from 'express-rate-limit';
import type { Request, Response } from 'express';

const AUTH_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const AI_LIMIT_WINDOW_MS = 15 * 60 * 1000;

function respondWithRateLimit(
  req: Request,
  res: Response,
  limiter: 'auth' | 'ai',
  windowMs: number,
): void {
  const rateLimitInfo = (req as Request & { rateLimit?: { resetTime?: Date } }).rateLimit;
  const retryAfterSeconds = rateLimitInfo?.resetTime
    ? Math.max(1, Math.ceil((rateLimitInfo.resetTime.getTime() - Date.now()) / 1000))
    : Math.ceil(windowMs / 1000);
  const message = limiter === 'auth'
    ? `Too many authentication attempts. Please wait ${retryAfterSeconds} seconds and try again.`
    : `Too many AI requests. Please wait ${retryAfterSeconds} seconds and try again.`;

  res.setHeader('Retry-After', String(retryAfterSeconds));
  console.warn('[rate-limit] request rejected', {
    source: 'express_rate_limiter',
    limiter,
    method: req.method,
    path: req.path,
    retryAfterSeconds,
  });
  res.status(429).json({
    success: false,
    message,
    error: { code: 'RATE_LIMITED' },
  });
}

export const authRateLimit = rateLimit({
  windowMs: AUTH_LIMIT_WINDOW_MS,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => respondWithRateLimit(req, res, 'auth', AUTH_LIMIT_WINDOW_MS),
});

export const aiRateLimit = rateLimit({
  windowMs: AI_LIMIT_WINDOW_MS,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => respondWithRateLimit(req, res, 'ai', AI_LIMIT_WINDOW_MS),
});
