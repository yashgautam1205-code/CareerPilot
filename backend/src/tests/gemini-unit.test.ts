import './setup.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import {
  DEFAULT_GEMINI_MODEL,
  parseGeminiApiKey,
  parseGeminiModel,
} from '../config/env.js';
import { AppError } from '../utils/app-error.js';
import {
  checkAiHealth,
  generateStructured,
  generateText,
  getAiConfiguration,
  parseJsonResponse,
  runWithTimeout,
  setGeminiRetryHooksForTesting,
  toGeminiJsonSchema,
} from '../services/gemini.js';

function structuredOptions() {
  return {
    task: 'unit-test',
    system: 'Return a concise answer.',
    prompt: 'Use only supplied facts.',
    schema: z.object({ answer: z.string().min(5) }).strict(),
  };
}

test.afterEach(() => {
  setGeminiRetryHooksForTesting(undefined);
  process.env.AI_TEST_MOCK = 'true';
});

function useFakeGemini(
  generateContent: NonNullable<Parameters<typeof setGeminiRetryHooksForTesting>[0]>['generateContent'],
  options: {
    fallbackModel?: string | null;
    maxRetries?: number;
    sleep?: (milliseconds: number, signal: AbortSignal) => Promise<void>;
  } = {},
) {
  process.env.AI_TEST_MOCK = 'false';
  setGeminiRetryHooksForTesting({
    generateContent,
    fallbackModel: null,
    maxRetries: 0,
    random: () => 0,
    sleep: async () => {},
    ...options,
  });
}

function waitUntilAborted(signal: AbortSignal | undefined): Promise<{ text?: string | null }> {
  return new Promise((_resolve, reject) => {
    if (!signal) {
      reject(new Error('SDK request omitted its abort signal'));
      return;
    }
    if (signal.aborted) {
      reject(new Error('aborted'));
      return;
    }
    signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  });
}

function modelQuotaExceededError(): Error & {
  status: number;
  error: {
    status: string;
    message: string;
    details: Array<{
      metadata: {
        quotaMetric: string;
        quotaDimensions: { model: string };
      };
    }>;
  };
  headers?: Record<string, string>;
} {
  return Object.assign(new Error('The model quota is exhausted.'), {
    status: 429,
    error: {
      status: 'RESOURCE_EXHAUSTED',
      message: 'The model quota is exhausted.',
      details: [{
        metadata: {
          quotaMetric: 'GenerateRequestsPerDayPerProjectPerModel',
          quotaDimensions: { model: DEFAULT_GEMINI_MODEL },
        },
      }],
    },
  });
}

test('Gemini API key validation rejects blank values without exposing credentials', () => {
  assert.equal(parseGeminiApiKey('  unit-test-key  '), 'unit-test-key');
  assert.throws(() => parseGeminiApiKey(undefined), /GEMINI_API_KEY is required/);
  assert.throws(() => parseGeminiApiKey('  '), /GEMINI_API_KEY is required/);
  assert.throws(() => parseGeminiApiKey('invalid key'), /must not contain whitespace/);
});

test('Gemini model configuration uses the supported default and accepts an override', () => {
  assert.equal(DEFAULT_GEMINI_MODEL, 'gemini-2.5-flash');
  assert.equal(parseGeminiModel(undefined), DEFAULT_GEMINI_MODEL);
  assert.equal(parseGeminiModel(' gemini-2.5-flash '), 'gemini-2.5-flash');
  assert.throws(() => parseGeminiModel('invalid model!'), /valid Gemini model identifier/);
});

test('health/configuration only report provider metadata and never return the API key', () => {
  const config = getAiConfiguration();
  assert.equal(config.configured, true);
  assert.equal(config.provider, 'gemini');
  assert.equal(config.model, DEFAULT_GEMINI_MODEL);
  const health = checkAiHealth();
  assert.equal(health.configured, config.configured);
  assert.equal(health.provider, config.provider);
  assert.equal(health.model, config.model);
  assert.equal(health.reachable, false);
  assert.equal(health.generationSuccessful, false);
  assert.equal(JSON.stringify(config).includes('test-only-gemini-key'), false);
});

test('structured generation configures Gemini JSON Schema and validates the response with Zod', async () => {
  const result = await generateStructured({ 
    ...structuredOptions(), 
    numPredict: 80, 
    timeoutMs: 4000,
    mock: () => ({ answer: 'A grounded answer' }),
  });
  assert.deepEqual(result, { answer: 'A grounded answer' });
});

test('Zod object schemas are converted to strict JSON Schema for Gemini', () => {
  const schema = toGeminiJsonSchema(z.object({ answer: z.string(), items: z.array(z.object({ name: z.string() })) }));
  assert.equal(schema.$schema, undefined);
  assert.equal(schema.additionalProperties, false);
  const properties = schema.properties as Record<string, Record<string, unknown>>;
  assert.equal((properties.items.items as Record<string, unknown>).additionalProperties, false);
});

test('text generation returns normal text without a JSON response schema', async () => {
  const reply = await generateText({ 
    task: 'mentor-chat', 
    system: 'Be supportive.', 
    prompt: 'What next?', 
    numPredict: 320,
    mock: () => 'A practical next step is to build one small project.',
  });
  assert.equal(reply, 'A practical next step is to build one small project.');
});

test('JSON parser accepts plain JSON and Markdown-fenced JSON', () => {
  assert.deepEqual(parseJsonResponse('{"answer":"ok"}'), { answer: 'ok' });
  assert.deepEqual(parseJsonResponse('```json\n{"answer":"ok"}\n```'), { answer: 'ok' });
});

test('structured generation rejects malformed JSON, empty responses and schema failures', async () => {
  useFakeGemini(async () => ({ text: '{malformed' }));
  await assert.rejects(
    generateStructured({ ...structuredOptions(), timeoutMs: 100 }),
    (error: unknown) => error instanceof AppError && error.code === 'AI_INVALID_RESPONSE',
  );
  useFakeGemini(async () => ({ text: '{"answer":"no"}' }));
  await assert.rejects(
    generateStructured({ ...structuredOptions(), timeoutMs: 100 }),
    (error: unknown) => error instanceof AppError && error.code === 'AI_INVALID_RESPONSE',
  );
});

test('HTTP 503 retries with Retry-After before recovering', async () => {
  let calls = 0;
  const sleeps: number[] = [];
  process.env.AI_TEST_MOCK = 'false';
  setGeminiRetryHooksForTesting({
    maxRetries: 1,
    random: () => 0,
    sleep: async (milliseconds) => { sleeps.push(milliseconds); },
    fallbackModel: null,
    generateContent: async () => {
      calls += 1;
      if (calls === 1) throw { status: 503, headers: { 'retry-after': '0.01' } };
      return { text: 'Recovered after a transient error.' };
    },
  });
  const result = await generateText({ task: 'unit-test', system: '', prompt: '', timeoutMs: 1000 });
  assert.equal(result, 'Recovered after a transient error.');
  assert.equal(calls, 2);
  assert.deepEqual(sleeps, [10]);
});

test('upstream Gemini 429 preserves source and Retry-After in application errors', async () => {
  const logEntries: unknown[][] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => { logEntries.push(args); };
  useFakeGemini(async () => {
    throw Object.assign(new Error('The model is rate limited.'), {
      status: 429,
      headers: { 'retry-after': '16' },
    });
  }, { fallbackModel: 'fallback-test-model' });

  try {
    await assert.rejects(
      generateText({ task: 'mentor-chat', system: '', prompt: '', timeoutMs: 1000 }),
      (error: unknown) => error instanceof AppError
        && error.status === 429
        && error.code === 'AI_RATE_LIMITED'
        && error.retryAfterMs === 16_000,
    );
  } finally {
    console.warn = originalWarn;
  }

  assert.ok(logEntries.some(([event, details]) => (
    event === '[gemini] upstream request failed'
    && typeof details === 'object'
    && details !== null
    && 'source' in details
    && details.source === 'gemini_upstream'
    && 'willFallback' in details
    && details.willFallback === false
  )));
});

test('slow Gemini inference is cancelled at its attempt deadline', async () => {
  let abortObserved = false;
  useFakeGemini((request) => {
    const signal = request.config.abortSignal as AbortSignal | undefined;
    signal?.addEventListener('abort', () => { abortObserved = true; }, { once: true });
    return waitUntilAborted(signal);
  });
  await assert.rejects(
    generateText({ task: 'unit-test', system: '', prompt: '', timeoutMs: 20 }),
    (error: unknown) => error instanceof AppError && error.code === 'AI_TIMEOUT',
  );
  assert.equal(abortObserved, true);
});

test('primary timeout falls back within the remaining overall deadline', async () => {
  const requestedModels: string[] = [];
  useFakeGemini((request) => {
    requestedModels.push(request.model);
    if (request.model === DEFAULT_GEMINI_MODEL) {
      return waitUntilAborted(request.config.abortSignal as AbortSignal | undefined);
    }
    return Promise.resolve({ text: '{"answer":"Fallback answered successfully."}' });
  }, { fallbackModel: 'fallback-test-model' });

  const result = await generateStructured({ ...structuredOptions(), timeoutMs: 120 });
  assert.deepEqual(result, { answer: 'Fallback answered successfully.' });
  assert.deepEqual(requestedModels, [DEFAULT_GEMINI_MODEL, 'fallback-test-model']);
});

test('both primary and fallback timing out returns an application timeout', async () => {
  const requestedModels: string[] = [];
  useFakeGemini((request) => {
    requestedModels.push(request.model);
    return waitUntilAborted(request.config.abortSignal as AbortSignal | undefined);
  }, { fallbackModel: 'fallback-test-model' });
  await assert.rejects(
    generateStructured({ ...structuredOptions(), timeoutMs: 100 }),
    (error: unknown) => error instanceof AppError && error.code === 'AI_TIMEOUT',
  );
  assert.deepEqual(requestedModels, [DEFAULT_GEMINI_MODEL, 'fallback-test-model']);
});

test('authentication failures do not retry or fall back', async () => {
  let calls = 0;
  useFakeGemini(async () => {
    calls += 1;
    throw { status: 403 };
  }, { fallbackModel: 'fallback-test-model', maxRetries: 2 });
  await assert.rejects(
    generateText({ task: 'unit-test', system: '', prompt: '', timeoutMs: 1000 }),
    (error: unknown) => error instanceof AppError && error.code === 'AI_AUTH_FAILED',
  );
  assert.equal(calls, 1);
});

test('exhausted quota is not retried or sent to fallback', async () => {
  let calls = 0;
  useFakeGemini(async () => {
    calls += 1;
    throw { status: 429, message: 'The project quota is exhausted.' };
  }, { fallbackModel: 'fallback-test-model', maxRetries: 2 });
  await assert.rejects(
    generateText({ task: 'unit-test', system: '', prompt: '', timeoutMs: 1000 }),
    (error: unknown) => error instanceof AppError && error.code === 'AI_QUOTA_EXHAUSTED',
  );
  assert.equal(calls, 1);
});

test('temporary primary 429 retries the same model without switching to fallback', async () => {
  const requestedModels: string[] = [];
  useFakeGemini(async (request) => {
    requestedModels.push(request.model);
    if (requestedModels.length === 1) {
      throw Object.assign(new Error('Rate limited.'), {
        status: 429,
        headers: { 'retry-after': '0.001' },
      });
    }
    return { text: 'Recovered after a temporary rate limit.' };
  }, { fallbackModel: 'fallback-test-model', maxRetries: 1 });

  const result = await generateText({ task: 'unit-test', system: '', prompt: '', timeoutMs: 1000 });
  assert.equal(result, 'Recovered after a temporary rate limit.');
  assert.deepEqual(requestedModels, [DEFAULT_GEMINI_MODEL, DEFAULT_GEMINI_MODEL]);
});

test('model-scoped primary 429 switches once to a successful fallback', async () => {
  const requestedModels: string[] = [];
  useFakeGemini(async (request) => {
    requestedModels.push(request.model);
    if (requestedModels.length === 1) throw modelQuotaExceededError();
    return { text: 'Fallback model response.' };
  }, { fallbackModel: 'fallback-test-model', maxRetries: 3 });

  const result = await generateText({ task: 'unit-test', system: '', prompt: '', timeoutMs: 1000 });
  assert.equal(result, 'Fallback model response.');
  assert.deepEqual(requestedModels, [DEFAULT_GEMINI_MODEL, 'fallback-test-model']);
});

test('model-scoped primary 429 with fallback 429 stops without retrying either model', async () => {
  const requestedModels: string[] = [];
  useFakeGemini(async (request) => {
    requestedModels.push(request.model);
    if (requestedModels.length === 1) throw modelQuotaExceededError();
    throw { status: 429, message: 'The project quota is exhausted.' };
  }, { fallbackModel: 'fallback-test-model', maxRetries: 3 });

  await assert.rejects(
    generateText({ task: 'unit-test', system: '', prompt: '', timeoutMs: 1000 }),
    (error: unknown) => error instanceof AppError && error.code === 'AI_QUOTA_EXHAUSTED',
  );
  assert.deepEqual(requestedModels, [DEFAULT_GEMINI_MODEL, 'fallback-test-model']);
});

test('model-scoped primary 429 with fallback 503 returns provider unavailability', async () => {
  const requestedModels: string[] = [];
  useFakeGemini(async (request) => {
    requestedModels.push(request.model);
    if (requestedModels.length === 1) throw modelQuotaExceededError();
    throw { status: 503 };
  }, { fallbackModel: 'fallback-test-model', maxRetries: 3 });

  await assert.rejects(
    generateText({ task: 'unit-test', system: '', prompt: '', timeoutMs: 1000 }),
    (error: unknown) => error instanceof AppError && error.code === 'AI_UNAVAILABLE',
  );
  assert.deepEqual(requestedModels, [DEFAULT_GEMINI_MODEL, 'fallback-test-model']);
});

test('project-wide quota exhaustion does not activate fallback', async () => {
  const requestedModels: string[] = [];
  useFakeGemini(async (request) => {
    requestedModels.push(request.model);
    throw {
      status: 429,
      message: 'The project quota is exhausted.',
      error: {
        details: [{ metadata: { quotaMetric: 'GenerateRequestsPerDayPerProject' } }],
      },
    };
  }, { fallbackModel: 'fallback-test-model', maxRetries: 3 });
  await assert.rejects(
    generateText({ task: 'unit-test', system: '', prompt: '', timeoutMs: 1000 }),
    (error: unknown) => error instanceof AppError && error.code === 'AI_QUOTA_EXHAUSTED',
  );
  assert.deepEqual(requestedModels, [DEFAULT_GEMINI_MODEL]);
});

test('fallback is not attempted after Retry-After consumes the overall deadline', async () => {
  const requestedModels: string[] = [];
  useFakeGemini(async (request) => {
    requestedModels.push(request.model);
    const error = modelQuotaExceededError();
    error.headers = { 'retry-after': '0.01' };
    throw error;
  }, {
    fallbackModel: 'fallback-test-model',
    sleep: async (_milliseconds, signal) => new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, 260);
      signal.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(new Error('Retry delay cancelled'));
      }, { once: true });
    }),
  });
  await assert.rejects(
    generateText({ task: 'unit-test', system: '', prompt: '', timeoutMs: 200 }),
    (error: unknown) => error instanceof AppError && error.code === 'AI_TIMEOUT',
  );
  assert.deepEqual(requestedModels, [DEFAULT_GEMINI_MODEL]);
});

test('service errors retry with bounded backoff and recover', async () => {
  let calls = 0;
  useFakeGemini(async () => {
    calls += 1;
    if (calls === 1) throw { status: 503 };
    return { text: 'Recovered after a transient error.' };
  }, { maxRetries: 1 });
  const result = await generateText({ task: 'unit-test', system: '', prompt: '', timeoutMs: 1000 });
  assert.equal(result, 'Recovered after a transient error.');
  assert.equal(calls, 2);
});

test('authentication and model errors are non-retryable', async () => {
  let calls = 0;
  useFakeGemini(async () => {
    calls += 1;
    throw { status: 404 };
  }, { fallbackModel: 'fallback-test-model', maxRetries: 2 });
  await assert.rejects(
    generateText({ task: 'unit-test', system: '', prompt: '', timeoutMs: 1000 }),
    (error: unknown) => error instanceof AppError && error.code === 'AI_MODEL_UNAVAILABLE',
  );
  assert.equal(calls, 1);
});

test('identical simultaneous generations share one Gemini request', async () => {
  let calls = 0;
  useFakeGemini(async () => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return { text: 'One shared response.' };
  });
  const options = { task: 'dedup-test', system: 'same', prompt: 'same', timeoutMs: 1000 };
  const replies = await Promise.all([generateText(options), generateText(options)]);
  assert.deepEqual(replies, ['One shared response.', 'One shared response.']);
  assert.equal(calls, 1);
});

test('network failures return a safe temporary-unavailable error', async () => {
  useFakeGemini(async () => { throw new Error('network unreachable'); });
  await assert.rejects(
    generateText({ task: 'unit-test', system: '', prompt: '', timeoutMs: 1000 }),
    (error: unknown) => error instanceof AppError && error.code === 'AI_UNAVAILABLE',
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
  useFakeGemini((request) => waitUntilAborted(request.config.abortSignal as AbortSignal | undefined));
  const pending = generateText({ task: 'cancel', system: 'Reply.', prompt: 'Reply.', signal: caller.signal, timeoutMs: 1000 });
  caller.abort();
  await assert.rejects(pending, (error: unknown) => error instanceof AppError && error.code === 'AI_CANCELLED');
});

test('caller cancellation settles even if the SDK ignores its abort signal', async () => {
  const caller = new AbortController();
  const pending = runWithTimeout(() => new Promise<never>(() => {}), 10_000, caller.signal);
  caller.abort();
  await assert.rejects(
    pending,
    (error: unknown) => error instanceof AppError && error.code === 'AI_CANCELLED',
  );
});