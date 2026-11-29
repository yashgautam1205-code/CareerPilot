import './setup.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import { DEFAULT_GEMINI_MODEL, parseGeminiApiKey, parseGeminiModel } from '../config/env.js';
import { AppError } from '../utils/app-error.js';
import {
  checkAiHealth,
  generateStructured,
  generateText,
  getAiConfiguration,
  parseJsonResponse,
  runWithTimeout,
  setGeminiClientForTesting,
  toGeminiJsonSchema,
  type GeminiClientLike,
} from '../services/gemini.js';

function installResponse(text: string, finishReason = 'STOP'): void {
  setGeminiClientForTesting({
    models: {
      generateContent: async () => ({ text, candidates: [{ finishReason }] }),
    },
  });
}

function installFailure(status?: number, message = 'private API key details'): void {
  setGeminiClientForTesting({
    models: {
      generateContent: async () => {
        const error = new Error(message) as Error & { status?: number };
        if (status !== undefined) error.status = status;
        throw error;
      },
    },
  });
}

function structuredOptions() {
  return {
    task: 'unit-test',
    system: 'Return a concise answer.',
    prompt: 'Use only supplied facts.',
    schema: z.object({ answer: z.string().min(5) }).strict(),
  };
}

test.afterEach(() => {
  setGeminiClientForTesting(undefined);
  process.env.AI_TEST_MOCK = 'true';
});

test('Gemini API key validation rejects blank values without exposing credentials', () => {
  assert.equal(parseGeminiApiKey('  unit-test-key  '), 'unit-test-key');
  assert.throws(() => parseGeminiApiKey(undefined), /GEMINI_API_KEY is required/);
  assert.throws(() => parseGeminiApiKey('  '), /GEMINI_API_KEY is required/);
  assert.throws(() => parseGeminiApiKey('invalid key'), /must not contain whitespace/);
});

test('Gemini model configuration uses the supported default and accepts an override', () => {
  assert.equal(DEFAULT_GEMINI_MODEL, 'gemini-3.8-flash');
  assert.equal(parseGeminiModel(undefined), DEFAULT_GEMINI_MODEL);
  assert.equal(parseGeminiModel(' gemini-test-model '), 'gemini-test-model');
  assert.throws(() => parseGeminiModel('gemini model'), /valid Gemini model identifier/);
});

test('health/configuration only report provider metadata and never return the API key', () => {
  const config = getAiConfiguration();
  assert.equal(config.configured, true);
  assert.equal(config.provider, 'gemini');
  assert.equal(config.model, DEFAULT_GEMINI_MODEL);
  assert.deepEqual(checkAiHealth(), config);
  assert.equal(JSON.stringify(config).includes('test-only-gemini-key'), false);
});

test('structured generation configures Gemini JSON Schema and validates the response with Zod', async () => {
  let request: Parameters<GeminiClientLike['models']['generateContent']>[0] | undefined;
  setGeminiClientForTesting({
    models: {
      generateContent: async (parameters) => {
        request = parameters;
        return { text: '{"answer":"A grounded answer"}', candidates: [{ finishReason: 'STOP' }] };
      },
    },
  });

  const result = await generateStructured({ ...structuredOptions(), numPredict: 80, timeoutMs: 4000 });
  assert.deepEqual(result, { answer: 'A grounded answer' });
  assert.equal(request?.model, DEFAULT_GEMINI_MODEL);
  assert.equal(request?.contents, 'Use only supplied facts.');
  assert.equal(request?.config.systemInstruction, 'Return a concise answer.');
  assert.equal(request?.config.maxOutputTokens, 80);
  assert.equal(request?.config.responseMimeType, 'application/json');
  assert.deepEqual(request?.config.httpOptions, { timeout: 4000, retryOptions: { attempts: 1 } });
  assert.equal(Object.hasOwn(request?.config ?? {}, 'apiKey'), false);
  assert.equal(JSON.stringify(request).includes('test-only-gemini-key'), false);
});

test('Zod object schemas are converted to strict JSON Schema for Gemini', () => {
  const schema = toGeminiJsonSchema(z.object({ answer: z.string(), items: z.array(z.object({ name: z.string() })) }));
  assert.equal(schema.$schema, undefined);
  assert.equal(schema.additionalProperties, false);
  const properties = schema.properties as Record<string, Record<string, unknown>>;
  assert.equal((properties.items.items as Record<string, unknown>).additionalProperties, false);
});

test('text generation returns normal text without a JSON response schema', async () => {
  let request: Parameters<GeminiClientLike['models']['generateContent']>[0] | undefined;
  setGeminiClientForTesting({
    models: {
      generateContent: async (parameters) => {
        request = parameters;
        return { text: '  A practical next step is to build one small project.  ', candidates: [{ finishReason: 'STOP' }] };
      },
    },
  });

  const reply = await generateText({ task: 'mentor-chat', system: 'Be supportive.', prompt: 'What next?', numPredict: 320 });
  assert.equal(reply, 'A practical next step is to build one small project.');
  assert.equal(request?.config.maxOutputTokens, 320);
  assert.equal(request?.config.responseMimeType, undefined);
});

test('JSON parser accepts plain JSON and Markdown-fenced JSON', () => {
  assert.deepEqual(parseJsonResponse('{"answer":"ok"}'), { answer: 'ok' });
  assert.deepEqual(parseJsonResponse('```json\n{"answer":"ok"}\n```'), { answer: 'ok' });
});

test('structured generation rejects malformed JSON, empty responses and schema failures', async () => {
  installResponse('not JSON');
  await assert.rejects(generateStructured(structuredOptions()), (error: unknown) =>
    error instanceof AppError && error.code === 'AI_INVALID_RESPONSE');

  installResponse('   ');
  await assert.rejects(generateText({ task: 'empty', system: 'Reply.', prompt: 'Reply.' }), (error: unknown) =>
    error instanceof AppError && error.code === 'AI_INVALID_RESPONSE');

  installResponse('{}');
  await assert.rejects(generateStructured(structuredOptions()), (error: unknown) =>
    error instanceof AppError && error.code === 'AI_INVALID_RESPONSE');

  installResponse('{"answer":3}');
  await assert.rejects(generateStructured(structuredOptions()), (error: unknown) =>
    error instanceof AppError && error.code === 'AI_INVALID_RESPONSE');
});

test('truncated Gemini output is reported as a token limit and not returned as complete text', async () => {
  installResponse('{"answer":', 'MAX_TOKENS');
  await assert.rejects(generateStructured(structuredOptions()), (error: unknown) =>
    error instanceof AppError && error.code === 'AI_TOKEN_LIMIT');
});

test('rate-limit, authentication, model and temporary-service errors are mapped safely', async () => {
  const cases = [
    { status: 429, code: 'AI_RATE_LIMITED' },
    { status: 401, code: 'AI_AUTH_FAILED' },
    { status: 403, code: 'AI_AUTH_FAILED' },
    { status: 404, code: 'AI_MODEL_UNAVAILABLE' },
    { status: 503, code: 'AI_UNAVAILABLE' },
  ];
  for (const item of cases) {
    installFailure(item.status);
    await assert.rejects(
      generateText({ task: 'mapped-error', system: 'Reply.', prompt: 'Reply.' }),
      (error: unknown) => error instanceof AppError
        && error.code === item.code
        && !error.message.includes('private API key'),
    );
  }
});

test('network failures return a safe temporary-unavailable error', async () => {
  installFailure(undefined, 'connection failed; api key is private');
  await assert.rejects(
    generateText({ task: 'network-failure', system: 'Reply.', prompt: 'Reply.' }),
    (error: unknown) => error instanceof AppError
      && error.code === 'AI_UNAVAILABLE'
      && !error.message.includes('private'),
  );
});

test('request timeout aborts generation and caller cancellation is propagated', async () => {
  let aborted = false;
  const timeout = runWithTimeout((signal) => new Promise<never>((_resolve, reject) => {
    signal.addEventListener('abort', () => {
      aborted = true;
      reject(new Error('aborted'));
    }, { once: true });
  }), 10).catch((error: unknown) => error);
  const timeoutError = await timeout;
  assert.ok(timeoutError instanceof AppError);
  assert.equal(timeoutError.code, 'AI_TIMEOUT');
  assert.equal(aborted, true);

  const caller = new AbortController();
  setGeminiClientForTesting({
    models: {
      generateContent: async ({ config }) => new Promise((_resolve, reject) => {
        config.abortSignal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      }),
    },
  });
  const pending = generateText({ task: 'cancel', system: 'Reply.', prompt: 'Reply.', signal: caller.signal, timeoutMs: 1000 });
  caller.abort();
  await assert.rejects(pending, (error: unknown) => error instanceof AppError && error.code === 'AI_CANCELLED');
});

test('AI test fixtures remain isolated to NODE_ENV=test and AI_TEST_MOCK=true', async () => {
  process.env.AI_TEST_MOCK = 'false';
  installResponse('A real mocked SDK response.');
  assert.equal(await generateText({ task: 'test-mock-gate', system: 'Reply.', prompt: 'Reply.', mock: () => 'fixture' }), 'A real mocked SDK response.');
});
