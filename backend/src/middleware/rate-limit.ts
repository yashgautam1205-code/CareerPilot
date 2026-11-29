import { rateLimit } from 'express-rate-limit';

function rateLimitResponse(_req: unknown, res: { status: (status: number) => { json: (body: unknown) => void } }): void {
  res.status(429).json({
    success: false,
    message: 'Too many authentication attempts. Try again later.',
    error: { code: 'RATE_LIMITED' },
  });
}

export const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitResponse,
});

export const aiRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      message: 'Too many AI requests. Please wait a little and try again.',
      error: { code: 'RATE_LIMITED' },
    });
  },
});
