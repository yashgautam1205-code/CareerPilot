import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError, apiClient } from './api.js';

globalThis.window = globalThis;
const originalFetch = globalThis.fetch;

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

test.afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('API client returns successful AI responses', async () => {
  globalThis.fetch = async () => jsonResponse(200, {
    success: true,
    message: 'Generated.',
    data: { answer: 'Career guidance.' },
  });

  const response = await apiClient.post('/careers/recommendations', {}, { timeoutMs: 100 });
  assert.equal(response.data.answer, 'Career guidance.');
});

test('API client preserves backend 429, 503, and 504 error formats', async (context) => {
  for (const [status, code, message] of [
    [429, 'RATE_LIMITED', 'Please wait before trying again.'],
    [503, 'AI_UNAVAILABLE', 'AI services are temporarily busy.'],
    [504, 'AI_TIMEOUT', 'The AI request took too long.'],
  ]) {
    await context.test(`HTTP ${status}`, async () => {
      globalThis.fetch = async () => jsonResponse(status, {
        success: false,
        message,
        error: { code },
      });

      await assert.rejects(
        apiClient.post('/mentor/chat', { message: 'Help' }, { timeoutMs: 100 }),
        (error) => error instanceof ApiError
          && error.status === status
          && error.code === code
          && error.message === message,
      );
    });
  }
});

test('quota errors give retry and account-quota guidance without provider details', async () => {
  globalThis.fetch = async () => {
    const response = jsonResponse(429, {
      success: false,
      message: 'AI usage quota has been exhausted.',
      error: { code: 'AI_QUOTA_EXHAUSTED' },
    });
    response.headers.set('Retry-After', '16');
    return response;
  };

  await assert.rejects(
    apiClient.post('/careers/recommendations', {}, { timeoutMs: 100 }),
    (error) => error instanceof ApiError
      && error.message.includes('Try again')
      && error.message.includes('check your account')
      && error.message.includes('16 seconds')
      && !error.message.includes('provider'),
  );
});

test('HTTP 500 errors are shown as recoverable application failures', async () => {
  globalThis.fetch = async () => jsonResponse(500, {
    success: false,
    message: 'An internal server error occurred.',
    error: { code: 'INTERNAL_SERVER_ERROR' },
  });

  await assert.rejects(
    apiClient.post('/mentor/chat', { message: 'Help' }, { timeoutMs: 100 }),
    (error) => error instanceof ApiError
      && error.status === 500
      && error.message.includes('try again shortly'),
  );
});

test('API request timeout settles even when fetch ignores abort', async () => {
  globalThis.fetch = async () => new Promise(() => {});

  await assert.rejects(
    apiClient.post('/mentor/chat', { message: 'Help' }, { timeoutMs: 10 }),
    (error) => error instanceof ApiError && error.code === 'REQUEST_TIMEOUT',
  );
});

test('caller cancellation settles independently of fetch and is not reported as timeout', async () => {
  globalThis.fetch = async () => new Promise(() => {});
  const controller = new AbortController();
  const pending = apiClient.post('/mentor/chat', { message: 'Help' }, {
    timeoutMs: 1000,
    signal: controller.signal,
  });
  controller.abort();

  await assert.rejects(
    pending,
    (error) => error instanceof ApiError && error.code === 'REQUEST_CANCELLED',
  );
});

test('network failures are reported and a later submission can succeed', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    if (calls === 1) throw new TypeError('Network unavailable');
    return jsonResponse(200, { success: true, message: 'Generated.', data: { reply: 'Ready.' } });
  };

  await assert.rejects(
    apiClient.post('/mentor/chat', { message: 'Help' }, { timeoutMs: 100 }),
    (error) => error instanceof ApiError && error.code === 'NETWORK_ERROR',
  );
  const retry = await apiClient.post('/mentor/chat', { message: 'Help' }, { timeoutMs: 100 });
  assert.equal(retry.data.reply, 'Ready.');
});

test('overall request timeout also bounds a stalled token refresh', async () => {
  let calls = 0;
  globalThis.fetch = async (_url, options) => {
    calls += 1;
    if (calls === 1) return jsonResponse(401, {
      success: false,
      message: 'Authentication required.',
      error: { code: 'AUTHENTICATION_REQUIRED' },
    });
    return new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => {
        reject(new DOMException('Aborted', 'AbortError'));
      }, { once: true });
    });
  };

  await assert.rejects(
    apiClient.post('/careers/recommendations', {}, { timeoutMs: 10 }),
    (error) => error instanceof ApiError && error.code === 'REQUEST_TIMEOUT',
  );
  assert.equal(calls, 2);
});
