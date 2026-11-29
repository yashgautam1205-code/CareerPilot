import os from 'node:os';
import { z, type ZodType } from 'zod';
import { env } from '../config/env.js';
import { AppError } from '../utils/app-error.js';

export interface AiGenerationOptions<T> {
  task: string;
  system: string;
  prompt: string;
  schema: ZodType<T>;
  mock?: () => T;
  timeoutMs?: number;
  numPredict?: number;
  signal?: AbortSignal;
  onTiming?: (phase: 'inference' | 'json-parse' | 'validation', durationMs: number) => void;
}

export interface AiTextOptions {
  task: string;
  system: string;
  prompt: string;
  mock?: () => string;
  timeoutMs?: number;
  numPredict?: number;
  signal?: AbortSignal;
}

interface OllamaChatResponse {
  done?: unknown;
  done_reason?: unknown;
  message?: { content?: unknown };
  total_duration?: unknown;
  load_duration?: unknown;
  prompt_eval_count?: unknown;
  prompt_eval_duration?: unknown;
  eval_count?: unknown;
  eval_duration?: unknown;
}

interface OllamaStatus {
  configured: boolean;
  reachable: boolean;
  modelAvailable: boolean;
  model: string;
}

interface ChatResult {
  content: string;
  metrics: OllamaChatResponse;
}

let generationActive = false;

export function buildOllamaHeaders(clientId?: string, clientSecret?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (clientId && clientSecret) {
    headers['CF-Access-Client-Id'] = clientId;
    headers['CF-Access-Client-Secret'] = clientSecret;
  }
  return headers;
}

function ollamaHeaders(): Record<string, string> {
  return buildOllamaHeaders(env.ollamaAccessClientId, env.ollamaAccessClientSecret);
}

function isTestMockEnabled(): boolean {
  return env.nodeEnv === 'test' && process.env.AI_TEST_MOCK === 'true';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function positiveNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function recursivelyRestrictObjects(value: unknown): void {
  if (Array.isArray(value)) {
    value.forEach(recursivelyRestrictObjects);
    return;
  }
  if (!isRecord(value)) return;

  if (value.type === 'object' && isRecord(value.properties)) {
    value.additionalProperties = false;
  }
  Object.values(value).forEach(recursivelyRestrictObjects);
}

export function toOllamaJsonSchema<T>(schema: ZodType<T>): Record<string, unknown> {
  try {
    const jsonSchema = z.toJSONSchema(schema) as Record<string, unknown>;
    recursivelyRestrictObjects(jsonSchema);
    return jsonSchema;
  } catch {
    throw new AppError(500, 'AI_SCHEMA_UNSUPPORTED', 'The response schema cannot be sent to the local AI model.');
  }
}

export function parseJsonResponse(text: string): unknown {
  if (!text.trim()) {
    throw new AppError(502, 'AI_INVALID_RESPONSE', 'The local AI returned an empty response.');
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new AppError(502, 'AI_INVALID_RESPONSE', 'The local AI returned malformed JSON.');
  }
}

export async function runWithTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  callerSignal?: AbortSignal,
): Promise<T> {
  if (callerSignal?.aborted) {
    throw new AppError(499, 'AI_CANCELLED', 'The AI request was cancelled.');
  }

  const controller = new AbortController();
  let timedOut = false;
  let timeoutId: NodeJS.Timeout | undefined;
  const abortFromCaller = () => controller.abort();
  callerSignal?.addEventListener('abort', abortFromCaller, { once: true });

  try {
    return await Promise.race([
      operation(controller.signal),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => {
          timedOut = true;
          controller.abort();
          reject(new AppError(504, 'AI_TIMEOUT', 'The local AI request took too long. Please try again.'));
        }, timeoutMs);
      }),
    ]);
  } catch (error) {
    if (timedOut) {
      throw new AppError(504, 'AI_TIMEOUT', 'The local AI request took too long. Please try again.');
    }
    if (callerSignal?.aborted) {
      throw new AppError(499, 'AI_CANCELLED', 'The AI request was cancelled.');
    }
    throw error;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
    callerSignal?.removeEventListener('abort', abortFromCaller);
  }
}

function mapOllamaError(error: unknown): never {
  if (error instanceof AppError) throw error;
  const status = isRecord(error) && typeof error.status === 'number' ? error.status : undefined;
  if (status === 401 || status === 403) {
    throw new AppError(503, 'AI_AUTH_FAILED', 'The local AI service rejected the request credentials.');
  }
  if (status === 404) {
    throw new AppError(503, 'AI_MODEL_UNAVAILABLE', 'The configured local AI model is not available.');
  }
  if (status === 400) {
    throw new AppError(502, 'AI_BAD_REQUEST', 'The local AI service rejected the request.');
  }
  throw new AppError(503, 'AI_UNAVAILABLE', 'The local AI service is unavailable. Check that Ollama is running.');
}

function upstreamStatusError(status: number): AppError {
  if (status === 401 || status === 403) {
    return new AppError(503, 'AI_AUTH_FAILED', 'The local AI service rejected the request credentials.');
  }
  if (status === 404) {
    return new AppError(503, 'AI_MODEL_UNAVAILABLE', 'The configured local AI model is not available.');
  }
  if (status === 400) {
    return new AppError(502, 'AI_BAD_REQUEST', 'The local AI service rejected the request.');
  }
  return new AppError(503, 'AI_UNAVAILABLE', 'The local AI service is unavailable. Check that Ollama is running.');
}

function reportInference(
  task: string,
  wallMs: number,
  metrics: OllamaChatResponse | undefined,
  numPredict: number,
  memory: { beforeMiB: number; minimumMiB: number; afterMiB: number },
): void {
  console.info('[ollama] inference metrics', {
    task,
    model: env.ollamaModel,
    numPredict,
    completed: metrics?.done === true,
    doneReason: typeof metrics?.done_reason === 'string' ? metrics.done_reason : null,
    wallMs: Math.round(wallMs),
    modelTotalMs: positiveNumber(metrics?.total_duration) === undefined
      ? null
      : Math.round(positiveNumber(metrics?.total_duration)! / 1_000_000),
    modelLoadMs: positiveNumber(metrics?.load_duration) === undefined
      ? null
      : Math.round(positiveNumber(metrics?.load_duration)! / 1_000_000),
    promptEvalMs: positiveNumber(metrics?.prompt_eval_duration) === undefined
      ? null
      : Math.round(positiveNumber(metrics?.prompt_eval_duration)! / 1_000_000),
    generationMs: positiveNumber(metrics?.eval_duration) === undefined
      ? null
      : Math.round(positiveNumber(metrics?.eval_duration)! / 1_000_000),
    promptTokens: positiveNumber(metrics?.prompt_eval_count) ?? null,
    generatedTokens: positiveNumber(metrics?.eval_count) ?? null,
    availableRamBeforeMiB: memory.beforeMiB,
    availableRamMinimumMiB: memory.minimumMiB,
    availableRamAfterMiB: memory.afterMiB,
  });
}

async function requestChat(options: {
  task: string;
  system: string;
  prompt: string;
  timeoutMs: number;
  numPredict: number;
  signal?: AbortSignal;
  format?: Record<string, unknown>;
}): Promise<ChatResult> {
  if (generationActive) {
    throw new AppError(503, 'AI_BUSY', 'Another local AI request is in progress. Please retry shortly.');
  }
  generationActive = true;

  const beforeMiB = Math.round(os.freemem() / (1024 * 1024));
  let minimumMiB = beforeMiB;
  const memoryTimer = setInterval(() => {
    minimumMiB = Math.min(minimumMiB, Math.round(os.freemem() / (1024 * 1024)));
  }, 1000);
  memoryTimer.unref();
  const startedAt = performance.now();
  let metrics: OllamaChatResponse | undefined;

  try {
    const url = new URL('api/chat', `${env.ollamaBaseUrl}/`);
    const result = await runWithTimeout(async (signal) => {
      let response: Response;
      try {
        response = await fetch(url, {
          method: 'POST',
          headers: ollamaHeaders(),
          body: JSON.stringify({
            model: env.ollamaModel,
            messages: [
              { role: 'system', content: options.system },
              { role: 'user', content: options.prompt },
            ],
            stream: false,
            keep_alive: env.ollamaKeepAlive,
            ...(options.format ? { format: options.format } : {}),
            options: {
              num_ctx: env.ollamaNumCtx,
              num_predict: options.numPredict,
              temperature: 0.2,
            },
          }),
          signal,
        });
      } catch (error) {
        if (options.signal?.aborted) {
          throw new AppError(499, 'AI_CANCELLED', 'The AI request was cancelled.');
        }
        throw error;
      }

      let payload: unknown;
      try {
        payload = await response.json() as unknown;
      } catch {
        throw new AppError(502, 'AI_INVALID_RESPONSE', 'The local AI service returned an invalid response.');
      }
      if (!response.ok) throw upstreamStatusError(response.status);
      if (!isRecord(payload)) {
        throw new AppError(502, 'AI_INVALID_RESPONSE', 'The local AI service returned an invalid response.');
      }
      metrics = payload as OllamaChatResponse;
      if (payload.done_reason === 'length') {
        throw new AppError(502, 'AI_TOKEN_LIMIT', 'The local AI reached its response limit before finishing. Please try a shorter request.');
      }
      if (payload.done !== true) {
        throw new AppError(502, 'AI_INCOMPLETE_RESPONSE', 'The local AI did not finish its response. Please retry.');
      }
      const message = payload.message;
      if (!isRecord(message) || typeof message.content !== 'string' || !message.content.trim()) {
        throw new AppError(502, 'AI_INVALID_RESPONSE', 'The local AI returned an empty response.');
      }
      return { content: message.content, metrics: payload as OllamaChatResponse };
    }, options.timeoutMs, options.signal);

    metrics = result.metrics;
    return result;
  } catch (error) {
    mapOllamaError(error);
  } finally {
    clearInterval(memoryTimer);
    reportInference(options.task, performance.now() - startedAt, metrics, options.numPredict, {
      beforeMiB,
      minimumMiB,
      afterMiB: Math.round(os.freemem() / (1024 * 1024)),
    });
    generationActive = false;
  }
}

export async function generateStructured<T>(options: AiGenerationOptions<T>): Promise<T> {
  if (isTestMockEnabled() && options.mock) {
    const parsed = options.schema.safeParse(options.mock());
    if (!parsed.success) {
      throw new AppError(502, 'AI_INVALID_RESPONSE', 'The test AI fixture did not match the response schema.');
    }
    options.onTiming?.('inference', 0);
    options.onTiming?.('json-parse', 0);
    options.onTiming?.('validation', 0);
    return parsed.data;
  }

  const schema = toOllamaJsonSchema(options.schema);
  const inferenceStartedAt = performance.now();
  const result = await requestChat({
    task: options.task,
    system: options.system,
    prompt: options.prompt,
    timeoutMs: options.timeoutMs ?? 90_000,
    numPredict: options.numPredict ?? 512,
    signal: options.signal,
    format: schema,
  });
  options.onTiming?.('inference', performance.now() - inferenceStartedAt);

  const parseStartedAt = performance.now();
  let raw: unknown;
  try {
    raw = parseJsonResponse(result.content);
  } finally {
    options.onTiming?.('json-parse', performance.now() - parseStartedAt);
  }

  const validationStartedAt = performance.now();
  const parsed = options.schema.safeParse(raw);
  options.onTiming?.('validation', performance.now() - validationStartedAt);
  if (!parsed.success) {
    throw new AppError(502, 'AI_INVALID_RESPONSE', 'The local AI response did not match the required format.');
  }
  return parsed.data;
}

export async function generateText(options: AiTextOptions): Promise<string> {
  if (isTestMockEnabled() && options.mock) return options.mock();

  const result = await requestChat({
    task: options.task,
    system: options.system,
    prompt: options.prompt,
    timeoutMs: options.timeoutMs ?? 60_000,
    numPredict: options.numPredict ?? 256,
    signal: options.signal,
  });
  return result.content.trim();
}

export async function getOllamaStatus(): Promise<OllamaStatus> {
  const url = new URL('api/tags', `${env.ollamaBaseUrl}/`);
  try {
    const response = await runWithTimeout(
      (signal) => fetch(url, { signal, headers: ollamaHeaders() }),
      5000,
    );
    if (!response.ok) {
      return { configured: true, reachable: false, modelAvailable: false, model: env.ollamaModel };
    }
    const payload: unknown = await response.json();
    if (!isRecord(payload) || !Array.isArray(payload.models)) {
      return { configured: true, reachable: false, modelAvailable: false, model: env.ollamaModel };
    }
    const modelAvailable = payload.models.some((model) =>
      isRecord(model) && model.name === env.ollamaModel,
    );
    return { configured: true, reachable: true, modelAvailable, model: env.ollamaModel };
  } catch {
    return { configured: true, reachable: false, modelAvailable: false, model: env.ollamaModel };
  }
}

export function getAiConfiguration(): { configured: boolean; provider: string; model: string } {
  return { configured: true, provider: env.aiProvider, model: env.ollamaModel };
}
