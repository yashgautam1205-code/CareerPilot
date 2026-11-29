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
  setGeminiRetryHooksForTesting,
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

function sdkFailure(
  status?: number,
  message = 'private API key details',
  details: { reason?: string; retryDelay?: string; retryAfter?: string; metric?: string } = {},
): Error & { status?: number; error?: unknown; headers?: Headers } {
  const error = new Error(`${status ?? ''} ${message}`) as Error & {
    status?: number;
    error?: unknown;
    headers?: Headers;
  };
  if (status !== undefined) {
    const apiError = {
      code: status,
      message,
      status: status === 429 ? 'RESOURCE_EXHAUSTED' : status === 503 ? 'UNAVAILABLE' : 'INVALID_ARGUMENT',
      details: [
        ...(details.reason ? [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: details.reason,
          metadata: details.metric ? { quotaMetric: details.metric } : {} }] : []),
        ...(details.retryDelay ? [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: details.retryDelay }] : []),
      ],
    };
    error.status = status;
    error.error = { error: apiError };
    error.headers = new Headers(details.retryAfter ? { 'Retry-After': details.retryAfter } : {});
  }
  return error;
}

function installFailure(
  status?: number,
  message = 'private API key details',
  details: { reason?: string; retryDelay?: string; retryAfter?: string; metric?: string } = {},
): void {
  setGeminiClientForTesting({
    models: {
      generateContent: async () => { throw sdkFailure(status, message, details); },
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
  setGeminiRetryHooksForTesting(undefined);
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
  assert.ok((request?.config.httpOptions.timeout ?? 0) > 3900 && (request?.config.httpOptions.timeout ?? 0) <= 4000);
  assert.deepEqual(request?.config.httpOptions.retryOptions, { attempts: 1 });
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

test('transient 429 retries once on success and honors Retry-After', async () => {
  let calls = 0;
  const delays: number[] = [];
  setGeminiRetryHooksForTesting({ sleep: async (milliseconds) => { delays.push(milliseconds); }, random: () => 0 });
  setGeminiClientForTesting({
    models: {
      generateContent: async () => {
        calls += 1;
        if (calls === 1) {
          throw sdkFailure(429, 'Rate limit exceeded.', {
            reason: 'rateLimitExceeded',
            retryDelay: '1.25s',
            retryAfter: '0.5',
            metric: 'generativelanguage.googleapis.com/generate_content_requests',
          });
        }
        return { text: 'A recovered response.', candidates: [{ finishReason: 'STOP' }] };
      },
    },
  });

  assert.equal(await generateText({ task: 'retry-success', system: 'Reply.', prompt: 'Try.' }), 'A recovered response.');
  assert.equal(calls, 2);
  assert.deepEqual(delays, [1250]);
});

test('exhausted 429 retries return a clear rate-limit error and safe upstream diagnostics', async () => {
  let calls = 0;
  const delays: number[] = [];
  const logs: unknown[][] = [];
  const originalWarn = console.warn;
  console.warn = (...values: unknown[]) => { logs.push(values); };
  setGeminiRetryHooksForTesting({ sleep: async (milliseconds) => { delays.push(milliseconds); }, random: () => 1 });
  setGeminiClientForTesting({
    models: {
      generateContent: async () => {
        calls += 1;
        throw sdkFailure(429, `${process.env.GEMINI_API_KEY} private API key details`, {
          reason: 'RATE_LIMIT_EXCEEDED',
          metric: 'generativelanguage.googleapis.com/generate_content_requests',
        });
      },
    },
  });

  try {
    await assert.rejects(
      generateText({ task: 'retry-exhausted', system: 'Reply.', prompt: 'Try.' }),
      (error: unknown) => error instanceof AppError
        && error.status === 429
        && error.code === 'AI_RATE_LIMITED'
        && /rate-limiting/i.test(error.message),
    );
  } finally {
    console.warn = originalWarn;
  }

  assert.equal(calls, 3);
  assert.deepEqual(delays, [250, 500]);
  assert.equal(logs.length, 3);
  const renderedLogs = JSON.stringify(logs);
  assert.match(renderedLogs, /"upstreamStatus":429/);
  assert.match(renderedLogs, /"upstreamCode":429/);
  assert.match(renderedLogs, /"providerStatus":"RESOURCE_EXHAUSTED"/);
  assert.match(renderedLogs, /"reason":"RATE_LIMIT_EXCEEDED"/);
  assert.match(renderedLogs, /"quotaMetric":"generativelanguage\.googleapis\.com\/generate_content_requests"/);
  assert.doesNotMatch(renderedLogs, /private API key details/);
  assert.doesNotMatch(renderedLogs, new RegExp(process.env.GEMINI_API_KEY ?? 'test-only-gemini-key'));
});

test('explicit quota exhaustion is not retried and gives a clear client error', async () => {
  let calls = 0;
  setGeminiRetryHooksForTesting({ sleep: async () => {}, random: () => 0 });
  setGeminiClientForTesting({
    models: {
      generateContent: async () => {
        calls += 1;
        throw sdkFailure(429, 'Quota exhausted for this model.', { reason: 'QUOTA_EXHAUSTED' });
      },
    },
  });

  await assert.rejects(
    generateText({ task: 'quota-exhausted', system: 'Reply.', prompt: 'Try.' }),
    (error: unknown) => error instanceof AppError
      && error.status === 429
      && error.code === 'AI_QUOTA_EXHAUSTED'
      && /quota.*exhausted/i.test(error.message)
      && /billing/i.test(error.message),
  );
  assert.equal(calls, 1);
});

test('503 service errors retry with bounded backoff and recover', async () => {
  let calls = 0;
  const delays: number[] = [];
  setGeminiRetryHooksForTesting({ sleep: async (milliseconds) => { delays.push(milliseconds); }, random: () => 1 });
  setGeminiClientForTesting({
    models: {
      generateContent: async () => {
        calls += 1;
        if (calls === 1) throw sdkFailure(503, 'Temporary service unavailable.');
        return { text: 'Recovered.', candidates: [{ finishReason: 'STOP' }] };
      },
    },
  });

  assert.equal(await generateText({ task: 'service-retry', system: 'Reply.', prompt: 'Try.' }), 'Recovered.');
  assert.equal(calls, 2);
  assert.deepEqual(delays, [250]);
});

test('authentication and model errors are non-retryable', async () => {
  for (const item of [
    { status: 401, code: 'AI_AUTH_FAILED' },
    { status: 403, code: 'AI_AUTH_FAILED' },
    { status: 404, code: 'AI_MODEL_UNAVAILABLE' },
    { status: 400, code: 'AI_BAD_REQUEST' },
  ]) {
    let calls = 0;
    setGeminiClientForTesting({
      models: {
        generateContent: async () => {
          calls += 1;
          throw sdkFailure(item.status, 'private API key details');
        },
      },
    });
    await assert.rejects(
      generateText({ task: `non-retry-${item.status}`, system: 'Reply.', prompt: 'Try.' }),
      (error: unknown) => error instanceof AppError
        && error.code === item.code
        && !error.message.includes('private API key'),
    );
    assert.equal(calls, 1);
  }
});

test('identical simultaneous generations share one Gemini request', async () => {
  let calls = 0;
  setGeminiClientForTesting({
    models: {
      generateContent: async () => {
        calls += 1;
        await new Promise<void>((resolve) => setImmediate(resolve));
        return { text: 'Shared result.', candidates: [{ finishReason: 'STOP' }] };
      },
    },
  });
  const options = { task: 'duplicate', system: 'Reply.', prompt: 'Same prompt.' };
  const [first, second] = await Promise.all([generateText(options), generateText(options)]);
  assert.deepEqual([first, second], ['Shared result.', 'Shared result.']);
  assert.equal(calls, 1);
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
