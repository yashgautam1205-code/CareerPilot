import './setup.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import express from 'express';
import request from 'supertest';
import { app } from '../app.js';
import { errorHandler } from '../middleware/error-handler.js';
import { aiRateLimit } from '../middleware/rate-limit.js';
import { AppError } from '../utils/app-error.js';

// This file runs in its own process (node --test isolates files), so the
// in-memory rate limiter starts from a clean state and the limit is deterministic.
test('authentication rate limiting returns 429 after the configured threshold', async () => {
  const email = `ratelimit-${randomUUID()}@example.test`;
  let limited = false;
  let sawNonLimited = false;
  const logEntries: unknown[][] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => { logEntries.push(args); };

  try {
    for (let attempt = 0; attempt < 15; attempt += 1) {
      const response = await request(app)
        .post('/api/v1/auth/register')
        .send({ email, password: 'short', firstName: 'Rate', lastName: 'Limit' });

      if (response.status === 429) {
        limited = true;
        assert.equal(response.body.error.code, 'RATE_LIMITED');
        assert.equal(response.body.success, false);
        assert.ok(Number(response.headers['retry-after']) > 0);
      } else {
        sawNonLimited = true;
        assert.ok(response.status === 400, `Unexpected status ${response.status}`);
      }
    }
  } finally {
    console.warn = originalWarn;
  }

  assert.ok(sawNonLimited, 'Early attempts should be processed before the limit is reached.');
  assert.ok(limited, 'Rate limiter must eventually return 429.');
  assert.ok(logEntries.some(([event, details]) => (
    event === '[rate-limit] request rejected'
    && typeof details === 'object'
    && details !== null
    && 'limiter' in details
    && details.limiter === 'auth'
  )));
});

test('AI rate limiting returns retry guidance and logs its internal source', async () => {
  const limitedApp = express();
  limitedApp.post('/mentor/chat', aiRateLimit, (_req, res) => {
    res.status(201).json({ success: true });
  });
  const logEntries: unknown[][] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => { logEntries.push(args); };
  let limitedStatus = 0;
  let limitedCode: string | undefined;
  let limitedMessage = '';
  let retryAfter: string | undefined;

  try {
    for (let attempt = 0; attempt < 31; attempt += 1) {
      const response = await request(limitedApp).post('/mentor/chat');
      if (response.status === 429) {
        limitedStatus = response.status;
        limitedCode = response.body.error.code;
        limitedMessage = response.body.message;
        retryAfter = response.headers['retry-after'];
      }
    }
  } finally {
    console.warn = originalWarn;
  }

  assert.equal(limitedStatus, 429, 'The AI rate limiter should reject requests after its configured limit.');
  assert.equal(limitedCode, 'RATE_LIMITED');
  assert.match(limitedMessage, /wait \d+ seconds/);
  assert.ok(Number(retryAfter) > 0);
  assert.ok(logEntries.some(([event, details]) => (
    event === '[rate-limit] request rejected'
    && typeof details === 'object'
    && details !== null
    && 'limiter' in details
    && details.limiter === 'ai'
  )));
});

test('Gemini upstream 429 retains Retry-After and is logged as upstream', async () => {
  const errorApp = express();
  errorApp.get('/gemini-limit', (_req, _res, next) => {
    next(new AppError(
      429,
      'AI_RATE_LIMITED',
      'Gemini is rate limited. Please try again in about 16 seconds.',
      16_000,
    ));
  });
  errorApp.use(errorHandler);
  const logEntries: unknown[][] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => { logEntries.push(args); };
  let responseStatus = 0;
  let responseCode: string | undefined;
  let responseRetryAfter: string | undefined;

  try {
    const response = await request(errorApp).get('/gemini-limit');
    responseStatus = response.status;
    responseCode = response.body.error.code;
    responseRetryAfter = response.headers['retry-after'];
  } finally {
    console.warn = originalWarn;
  }

  assert.equal(responseStatus, 429);
  assert.equal(responseCode, 'AI_RATE_LIMITED');
  assert.equal(responseRetryAfter, '16');
  assert.ok(logEntries.some(([event, details]) => (
    event === '[api] rate-limited response'
    && typeof details === 'object'
    && details !== null
    && 'source' in details
    && details.source === 'gemini_upstream'
  )));
});
