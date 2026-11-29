import type { Request, RequestHandler } from 'express';
import { env } from '../config/env.js';
import { verifyAccessToken } from '../services/auth.service.js';
import { AppError } from '../utils/app-error.js';

export const requireAuth: RequestHandler = (req, _res, next) => {
  const authorization = req.get('authorization');
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) {
    next(new AppError(401, 'AUTHENTICATION_REQUIRED', 'Authentication is required.'));
    return;
  }

  void verifyAccessToken(token)
    .then((userId) => {
      req.auth = { userId };
      next();
    })
    .catch(next);
};

export function authenticatedUserId(req: Request): string {
  if (!req.auth?.userId) {
    throw new AppError(401, 'AUTHENTICATION_REQUIRED', 'Authentication is required.');
  }
  return req.auth.userId;
}

function normalizeOrigin(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

function isTrustedOrigin(candidate: string): boolean {
  const allowed = env.frontendOrigin
    .split(',')
    .map((value) => normalizeOrigin(value))
    .filter(Boolean);
  return allowed.includes(normalizeOrigin(candidate));
}

/**
 * CSRF / origin protection for browser-only, cookie-authenticated endpoints
 * (refresh and logout). Browsers always send an `Origin` header on cross-origin
 * and same-origin fetch/XHR POST requests; a missing `Origin`/`Referer` therefore
 * indicates a non-browser or forged request, which is rejected. A present
 * `Origin` (or the origin derived from `Referer`) must match an allowed
 * frontend origin. This complements the SameSite/HttpOnly/Secure cookie flags.
 */
export const requireTrustedOrigin: RequestHandler = (req, _res, next) => {
  const originHeader = req.get('origin');
  const refererHeader = req.get('referer');

  let source = originHeader ? normalizeOrigin(originHeader) : undefined;
  if (!source && refererHeader) {
    try {
      source = normalizeOrigin(new URL(refererHeader).origin);
    } catch {
      source = undefined;
    }
  }

  if (!source || !isTrustedOrigin(source)) {
    next(new AppError(403, 'UNTRUSTED_ORIGIN', 'Request origin is not allowed.'));
    return;
  }
  next();
};
