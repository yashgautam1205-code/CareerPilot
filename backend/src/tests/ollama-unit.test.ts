import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import { AppError } from '../utils/app-error.js';
import {
  buildOllamaHeaders,
  generateStructured,
  generateText,
  getOllamaStatus,
  parseJsonResponse,
  runWithTimeout,
  toOllamaJsonSchema,
} from '../services/ollama.js';
import { parseOllamaBaseUrl } from '../config/env.js';

const originalFetch = globalThis.fetch;

function installFetch(handler: typeof fetch): void {
  globalThis.fetch = handler;
}

test.afterEach(() => {
  globalThis.fetch = originalFetch;
});

function ollamaResponse(content: string, extra: Record<string, unknown> = {}): Response {
  return new Response(JSON.stringify({
    done: true,
    done_reason: 'stop',
    message: { content },
    ...extra,
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

test('JSON parser rejects empty and malformed output', () => {
  assert.deepEqual(parseJsonResponse('{"answer":"ok"}'), { answer: 'ok' });
  assert.throws(() => parseJsonResponse(''), (error: unknown) =>
    error instanceof AppError && error.code === 'AI_INVALID_RESPONSE');
  assert.throws(() => parseJsonResponse('not JSON'), (error: unknown) =>
    error instanceof AppError && error.code === 'AI_INVALID_RESPONSE');
});

test('Zod schemas become strict Ollama JSON Schema objects', () => {
  const schema = toOllamaJsonSchema(z.object({
    answer: z.string(),
    items: z.array(z.object({ name: z.string() })),
  }));
  assert.equal(schema.additionalProperties, false);
  const properties = schema.properties as Record<string, Record<string, unknown>>;
  assert.equal(((properties.items.items as Record<string, unknown>).additionalProperties), false);
});

test('structured generation sends JSON Schema and validates the response with Zod', async () => {
  let requestBody: Record<string, unknown> | undefined;
  installFetch(async (_input, init) => {
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return ollamaResponse('{"answer":"A grounded answer"}');
  });

  const schema = z.object({ answer: z.string().min(5) }).strict();
  const result = await generateStructured({
    task: 'unit-test',
    system: 'Return a grounded answer.',
    prompt: 'Use only supplied facts.',
    schema,
    numPredict: 80,
  });

  assert.deepEqual(result, { answer: 'A grounded answer' });
  assert.equal(requestBody?.model, 'llama3.1:8b');
  assert.equal(requestBody?.stream, false);
  assert.ok(requestBody?.format);
});

test('structured generation reports token-limit termination separately', async () => {
  installFetch(async () => ollamaResponse('{"answer":', { done_reason: 'length' }));
  await assert.rejects(
    generateStructured({
      task: 'truncated-test',
      system: 'Return JSON.',
      prompt: 'Answer.',
      schema: z.object({ answer: z.string() }),
      numPredict: 20,
    }),
    (error: unknown) => error instanceof AppError && error.code === 'AI_TOKEN_LIMIT',
  );
});

test('unfinished Ollama responses are distinct from token-limit termination', async () => {
  installFetch(async () => ollamaResponse('partial text', { done: false, done_reason: 'other' }));
  await assert.rejects(
    generateText({ task: 'unfinished-test', system: 'Be concise.', prompt: 'Reply.', numPredict: 20 }),
    (error: unknown) => error instanceof AppError && error.code === 'AI_INCOMPLETE_RESPONSE',
  );
});

test('conversational text is returned without requiring JSON or a response schema', async () => {
  let requestBody: Record<string, unknown> | undefined;
  installFetch(async (_input, init) => {
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return ollamaResponse('Try one small project this week, then reflect on what you learned.');
  });

  const reply = await generateText({
    task: 'mentor-chat',
    system: 'Answer naturally.',
    prompt: 'What should I practice?',
    numPredict: 320,
  });

  assert.equal(reply, 'Try one small project this week, then reflect on what you learned.');
  assert.equal((requestBody?.options as Record<string, unknown>).num_predict, 320);
  assert.equal(Object.hasOwn(requestBody ?? {}, 'format'), false);
});

test('structured generation rejects schema-invalid provider output', async () => {
  installFetch(async () => ollamaResponse('{"answer":3}'));
  await assert.rejects(
    generateStructured({
      task: 'invalid-test',
      system: 'Return JSON.',
      prompt: 'Answer.',
      schema: z.object({ answer: z.string() }),
      numPredict: 20,
    }),
    (error: unknown) => error instanceof AppError && error.code === 'AI_INVALID_RESPONSE',
  );
});

test('missing model is mapped to a safe unavailable-model error', async () => {
  installFetch(async () => new Response('{"error":"private model path details"}', { status: 404 }));
  await assert.rejects(
    generateText({ task: 'missing-model', system: 'Be concise.', prompt: 'Reply.', numPredict: 20 }),
    (error: unknown) =>
      error instanceof AppError
      && error.code === 'AI_MODEL_UNAVAILABLE'
      && !error.message.includes('private model path'),
  );
});

test('connection failures are mapped to safe local-service errors', async () => {
  installFetch(async () => { throw new TypeError('connection refused at private host'); });
  await assert.rejects(
    generateText({ task: 'offline', system: 'Be concise.', prompt: 'Reply.', numPredict: 20 }),
    (error: unknown) =>
      error instanceof AppError
      && error.code === 'AI_UNAVAILABLE'
      && !error.message.includes('private host'),
  );
});

test('timeouts abort the underlying operation', async () => {
  let aborted = false;
  const error = await runWithTimeout(
    (signal) => new Promise<never>((_resolve, reject) => {
      signal.addEventListener('abort', () => {
        aborted = true;
        reject(new Error('aborted'));
      }, { once: true });
    }),
    20,
  ).catch((caught: unknown) => caught);

  assert.ok(error instanceof AppError);
  assert.equal(error.code, 'AI_TIMEOUT');
  assert.equal(aborted, true);
});

test('caller cancellation is propagated safely', async () => {
  const controller = new AbortController();
  installFetch((_input, init) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
  }));
  const request = generateText({
    task: 'cancel',
    system: 'Be concise.',
    prompt: 'Reply.',
    signal: controller.signal,
    timeoutMs: 1000,
  });
  controller.abort();
  await assert.rejects(request, (error: unknown) =>
    error instanceof AppError && error.code === 'AI_CANCELLED');
});

test('only one generation can be active at a time', async () => {
  let release: ((response: Response) => void) | undefined;
  installFetch(async () => new Promise<Response>((resolve) => {
    release = resolve;
  }));
  const first = generateText({
    task: 'concurrency-first',
    system: 'Be concise.',
    prompt: 'Reply.',
    timeoutMs: 1000,
  });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.ok(release);

  await assert.rejects(
    generateText({ task: 'concurrency-second', system: 'Be concise.', prompt: 'Reply.' }),
    (error: unknown) => error instanceof AppError && error.code === 'AI_BUSY',
  );
  release(ollamaResponse('A short response.'));
  assert.equal(await first, 'A short response.');
});

test('health reports whether Ollama is reachable and the configured model is installed', async () => {
  installFetch(async () => new Response(JSON.stringify({ models: [{ name: 'llama3.1:8b' }] }), { status: 200 }));
  const status = await getOllamaStatus();
  assert.equal(status.reachable, true);
  assert.equal(status.modelAvailable, true);
});

test('Ollama base URL accepts HTTPS tunnels and local HTTP but rejects unsafe values', () => {
  assert.equal(parseOllamaBaseUrl('https://ollama.example.com'), 'https://ollama.example.com');
  assert.equal(parseOllamaBaseUrl('http://localhost:11434'), 'http://localhost:11434');
  assert.equal(parseOllamaBaseUrl('http://127.0.0.1:11434'), 'http://127.0.0.1:11434');
  assert.throws(() => parseOllamaBaseUrl('http://example.com:11434'));
  assert.throws(() => parseOllamaBaseUrl('ftp://localhost:11434'));
  assert.throws(() => parseOllamaBaseUrl('https://user:pass@ollama.example.com'));
  assert.throws(() => parseOllamaBaseUrl('https://ollama.example.com/path'));
  assert.throws(() => parseOllamaBaseUrl('not a url'));
});

test('Cloudflare Access headers are added only when both token values are present', () => {
  const withToken = buildOllamaHeaders('test-client-id', 'test-client-secret');
  assert.equal(withToken['CF-Access-Client-Id'], 'test-client-id');
  assert.equal(withToken['CF-Access-Client-Secret'], 'test-client-secret');
  const withoutToken = buildOllamaHeaders(undefined, undefined);
  assert.equal(Object.hasOwn(withoutToken, 'CF-Access-Client-Id'), false);
  assert.equal(Object.hasOwn(withoutToken, 'CF-Access-Client-Secret'), false);
});

test('upstream 401/403 map to a safe auth error without leaking details', async () => {
  installFetch(async () => new Response('{"error":"bad token details"}', { status: 403 }));
  await assert.rejects(
    generateText({ task: 'auth-failure', system: 'Be concise.', prompt: 'Reply.', numPredict: 20 }),
    (error: unknown) =>
      error instanceof AppError
      && error.code === 'AI_AUTH_FAILED'
      && !error.message.includes('bad token'),
  );
});
