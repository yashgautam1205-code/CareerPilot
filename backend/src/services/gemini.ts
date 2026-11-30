import { createHash } from 'node:crypto';
import { z, type ZodType } from 'zod';
import { env, getGeminiTaskTimeoutMs } from '../config/env.js';
import { AppError } from '../utils/app-error.js';
import { GoogleGenAI } from '@google/genai';

type AiTimingPhase =
  | 'inference'
  | 'primary-inference'
  | 'retry-delay'
  | 'fallback-inference'
  | 'json-parse'
  | 'validation';

export interface AiGenerationOptions<T> {
  task: string;
  system: string;
  prompt: string;
  schema: ZodType<T>;
  mock?: () => T;
  timeoutMs?: number;
  numPredict?: number;
  signal?: AbortSignal;
  onTiming?: (phase: AiTimingPhase, durationMs: number) => void;
}

export interface AiTextOptions {
  task: string;
  system: string;
  prompt: string;
  mock?: () => string;
  timeoutMs?: number;
  numPredict?: number;
  signal?: AbortSignal;
  onTiming?: (phase: AiTimingPhase, durationMs: number) => void;
}

interface GeminiRetryTestHooks {
  sleep?: (milliseconds: number, signal: AbortSignal) => Promise<void>;
  random?: () => number;
  generateContent?: (request: {
    model: string;
    contents: string;
    config: Record<string, unknown>;
  }) => Promise<{ text?: string | null }>;
  fallbackModel?: string | null;
  maxRetries?: number;
}

let retryTestHooks: GeminiRetryTestHooks | undefined;

export function setGeminiRetryHooksForTesting(hooks: GeminiRetryTestHooks | undefined): void {
  retryTestHooks = hooks;
}

let cachedClient: GoogleGenAI | undefined;

function geminiClient(): GoogleGenAI {
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({ apiKey: env.geminiApiKey });
  }
  return cachedClient;
}

function isTestMockEnabled(): boolean {
  return env.nodeEnv === 'test' && process.env.AI_TEST_MOCK === 'true';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function recursivelyRestrictObjects(value: unknown): void {
  if (Array.isArray(value)) {
    value.forEach(recursivelyRestrictObjects);
    return;
  }
  if (!isRecord(value)) return;

  if (value.type === 'object' && isRecord(value.properties) && value.additionalProperties === undefined) {
    value.additionalProperties = false;
  }
  Object.values(value).forEach(recursivelyRestrictObjects);
}

export function toGeminiJsonSchema<T>(schema: ZodType<T>): Record<string, unknown> {
  try {
    const jsonSchema = z.toJSONSchema(schema) as Record<string, unknown>;
    delete jsonSchema.$schema;
    recursivelyRestrictObjects(jsonSchema);
    return jsonSchema;
  } catch {
    throw new AppError(500, 'AI_SCHEMA_UNSUPPORTED', 'The response schema cannot be sent to Gemini.');
  }
}

export function parseJsonResponse(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new AppError(502, 'AI_INVALID_RESPONSE', 'Gemini returned an empty response.');
  }

  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  try {
    return JSON.parse(fenced?.[1] ?? trimmed) as unknown;
  } catch {
    throw new AppError(502, 'AI_INVALID_RESPONSE', 'Gemini returned malformed JSON.');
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
  let removeCallerAbortListener = () => {};
  const callerAborted = new Promise<never>((_, reject) => {
    if (!callerSignal) return;
    const onAbort = () => {
      controller.abort();
      reject(new AppError(499, 'AI_CANCELLED', 'The AI request was cancelled.'));
    };
    callerSignal.addEventListener('abort', onAbort, { once: true });
    removeCallerAbortListener = () => callerSignal.removeEventListener('abort', onAbort);
    if (callerSignal.aborted) onAbort();
  });

  try {
    return await Promise.race([
      operation(controller.signal),
      callerAborted,
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => {
          timedOut = true;
          controller.abort();
          reject(new AppError(504, 'AI_TIMEOUT', 'Gemini request took too long. Please try again.'));
        }, timeoutMs);
      }),
    ]);
  } catch (error) {
    if (timedOut) {
      throw new AppError(504, 'AI_TIMEOUT', 'Gemini request took too long. Please try again.');
    }
    if (callerSignal?.aborted) {
      throw new AppError(499, 'AI_CANCELLED', 'The AI request was cancelled.');
    }
    throw error;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
    removeCallerAbortListener();
  }
}

function numericStatus(error: unknown): number | undefined {
  if (!isRecord(error)) return undefined;
  const nestedError = isRecord(error.error) ? error.error : undefined;
  const response = isRecord(error.response) ? error.response : undefined;
  const status = error.status ?? error.statusCode ?? response?.status ?? nestedError?.code ?? nestedError?.status;
  if (typeof status === 'number') return status;
  if (typeof status === 'string' && /^\d{3}$/.test(status)) return Number(status);
  return undefined;
}

function parseRetryAfter(value: unknown, now = Date.now()): number | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const trimmed = value.trim();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) return Math.ceil(Number(trimmed) * 1000);
  const date = Date.parse(trimmed);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

function parseRetryDelay(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value;
  if (typeof value !== 'string') return undefined;
  const duration = value.trim().match(/^(\d+(?:\.\d+)?)(ms|s|sec|seconds|m|minutes)?$/i);
  if (duration) {
    const amount = Number(duration[1]);
    const unit = duration[2]?.toLowerCase();
    if (unit === 'ms') return Math.ceil(amount);
    if (unit === 'm' || unit === 'minutes') return Math.ceil(amount * 60_000);
    return Math.ceil(amount * 1000);
  }
  const retryPhrase = value.match(/retry\s+(?:after|in)\s+(\d+(?:\.\d+)?)\s*(ms|s|sec|seconds|m|minutes)?/i);
  if (!retryPhrase) return undefined;
  return parseRetryDelay(`${retryPhrase[1]}${retryPhrase[2] ?? 's'}`);
}

function findDiagnosticValue(
  value: unknown,
  keys: ReadonlySet<string>,
  depth = 0,
): unknown {
  if (depth > 6 || !isRecord(value)) return undefined;
  for (const [key, entry] of Object.entries(value)) {
    if (keys.has(key) && (typeof entry === 'string' || typeof entry === 'number')) return entry;
  }
  for (const entry of Object.values(value)) {
    if (Array.isArray(entry)) {
      for (const item of entry.slice(0, 30)) {
        const found = findDiagnosticValue(item, keys, depth + 1);
        if (found !== undefined) return found;
      }
    } else {
      const found = findDiagnosticValue(entry, keys, depth + 1);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

function responseRetryAfter(error: unknown): number | undefined {
  if (!isRecord(error)) return undefined;
  const response = isRecord(error.response) ? error.response : undefined;
  const headers = isRecord(error.headers)
    ? error.headers
    : response && isRecord(response.headers)
      ? response.headers
      : undefined;
  if (!headers) return undefined;
  let value: unknown;
  if (typeof headers.get === 'function') {
    value = (headers.get as (name: string) => unknown).call(headers, 'retry-after');
  } else {
    value = headers['retry-after'] ?? headers['Retry-After'];
  }
  return parseRetryAfter(value);
}

function safeDiagnosticToken(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const token = value.trim();
  if (!token || token.length > 160 || !/^[A-Za-z0-9_./:-]+$/.test(token)) return undefined;
  if (env.geminiApiKey && token.includes(env.geminiApiKey)) return undefined;
  return token;
}

interface GeminiDiagnostics {
  upstreamStatus?: number;
  providerCode?: string | number;
  providerStatus?: string;
  reason?: string;
  retryAfterMs?: number;
  quotaExhausted: boolean;
  quotaScope: 'model' | 'project' | 'unknown';
  providerMessage?: string;
  requestId?: string;
}

function quotaMetadata(value: unknown, depth = 0): string[] {
  if (depth > 8 || !isRecord(value)) return [];
  const found: string[] = [];
  for (const [key, entry] of Object.entries(value)) {
    if (/quota(?:metric|id|dimensions|scope|resource|limit)/i.test(key)) {
      found.push(key);
      if (typeof entry === 'string') found.push(entry);
      else if (typeof entry === 'number') found.push(String(entry));
      else if (Array.isArray(entry)) {
        for (const item of entry.slice(0, 20)) {
          if (typeof item === 'string' || typeof item === 'number') found.push(String(item));
          else found.push(...quotaMetadata(item, depth + 1));
        }
      } else if (isRecord(entry)) {
        for (const [dimension, dimensionValue] of Object.entries(entry)) {
          found.push(dimension);
          if (typeof dimensionValue === 'string' || typeof dimensionValue === 'number') {
            found.push(String(dimensionValue));
          }
        }
      }
    } else if (Array.isArray(entry)) {
      for (const item of entry.slice(0, 20)) found.push(...quotaMetadata(item, depth + 1));
    } else if (isRecord(entry)) {
      found.push(...quotaMetadata(entry, depth + 1));
    }
  }
  return found;
}

function classifyQuotaScope(error: unknown): 'model' | 'project' | 'unknown' {
  const evidence = quotaMetadata(error).join(' ').toLowerCase().replace(/[\s_-]+/g, '');
  if (/permodel|model(?:name|id)?quota|quota(?:metric|dimensions).*model/.test(evidence)) {
    return 'model';
  }
  if (/perproject|perday|dailyquota|billing|spendcap/.test(evidence)) {
    return 'project';
  }
  return 'unknown';
}

function geminiDiagnostics(error: unknown): GeminiDiagnostics {
  const body = isRecord(error) ? error : undefined;
  const nestedError = body && isRecord(body.error) ? body.error : body;
  const providerCodeValue = body?.code ?? nestedError?.code;
  const providerCode = typeof providerCodeValue === 'number'
    ? providerCodeValue
    : safeDiagnosticToken(providerCodeValue);
  const providerStatus = safeDiagnosticToken(body?.status ?? nestedError?.status);
  const reason = safeDiagnosticToken(findDiagnosticValue(nestedError, new Set(['reason'])));
  const retryInfoValue = findDiagnosticValue(nestedError, new Set(['retryDelay', 'retry_delay']));
  const retryInfo = parseRetryDelay(retryInfoValue);
  const message = typeof nestedError?.message === 'string'
    ? nestedError.message
    : typeof body?.message === 'string'
      ? body.message
      : '';
  const phraseRetry = parseRetryDelay(message);
  const headerRetry = responseRetryAfter(error);
  const hasRetryHint = headerRetry !== undefined || retryInfoValue !== undefined || phraseRetry !== undefined;
  const status = numericStatus(error) ?? (typeof providerCodeValue === 'number' ? providerCodeValue : undefined);
  const requestId = safeDiagnosticToken(findDiagnosticValue(body, new Set(['request_id', 'requestId'])));
  const normalizedReason = reason?.toLowerCase().replace(/[^a-z]/g, '') ?? '';
  const explicitQuotaExhaustion = status === 402
    || normalizedReason.includes('quotaexhausted')
    || normalizedReason.includes('quotaexceeded')
    || /billing|spend cap|prepay|daily quota|quota.{0,40}(?:billing|exhausted|depleted)|(?:exhausted|depleted).{0,40}quota/i.test(message);
  const retryAfterMs = Math.max(
    headerRetry ?? 0,
    retryInfo ?? 0,
    phraseRetry ?? 0,
  );
  const quotaExhausted = (status === 429 || status === 402) && explicitQuotaExhaustion;
  const quotaScope = quotaExhausted ? classifyQuotaScope(body) : 'unknown';

  return {
    upstreamStatus: status,
    providerCode,
    providerStatus,
    reason,
    retryAfterMs: hasRetryHint ? retryAfterMs : undefined,
    quotaExhausted,
    quotaScope,
    providerMessage: message,
    requestId,
  };
}

function isRetryableGeminiFailure(diagnostics: GeminiDiagnostics): boolean {
  if (diagnostics.upstreamStatus === 503) return true;
  if (diagnostics.upstreamStatus !== 429 || diagnostics.quotaExhausted) return false;
  return true;
}

function logUpstreamFailure(
  task: string,
  model: string,
  diagnostics: GeminiDiagnostics,
  attempt: number,
  willRetry: boolean,
  willFallback: boolean,
  timing: {
    phase: string;
    inferenceDurationMs: number;
    totalDurationMs: number;
  },
): void {
  console.warn('[gemini] upstream request failed', {
    source: 'gemini_upstream',
    task,
    model,
    ...timing,
    upstreamStatus: diagnostics.upstreamStatus ?? null,
    upstreamCode: diagnostics.providerCode ?? diagnostics.upstreamStatus ?? null,
    providerStatus: diagnostics.providerStatus ?? null,
    reason: diagnostics.reason ?? null,
    retryAfterMs: diagnostics.retryAfterMs ?? null,
    quotaExhausted: diagnostics.quotaExhausted,
    quotaScope: diagnostics.quotaScope,
    requestId: diagnostics.requestId ?? null,
    attempt,
    willRetry,
    willFallback,
  });
}

function retryWaitMessage(retryAfterMs: number | undefined): string {
  if (retryAfterMs === undefined) return 'Please wait before trying again.';
  const seconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
  return `Please try again in about ${seconds} seconds.`;
}

function mapGeminiError(error: unknown, diagnostics = geminiDiagnostics(error)): never {
  if (error instanceof AppError) throw error;
  const status = diagnostics.upstreamStatus;
  if ((status === 429 || status === 402) && diagnostics.quotaExhausted) {
    throw new AppError(
      status,
      'AI_QUOTA_EXHAUSTED',
      `AI usage quota has been exhausted. ${retryWaitMessage(diagnostics.retryAfterMs)} If this continues, check your account quota.`,
      diagnostics.retryAfterMs,
    );
  }
  if (status === 401 || status === 403) {
    throw new AppError(503, 'AI_AUTH_FAILED', 'AI service configuration requires attention.');
  }
  if (status === 404) {
    throw new AppError(503, 'AI_MODEL_UNAVAILABLE', 'AI services are temporarily busy. Please try again shortly.');
  }
  if (status === 429) {
    throw new AppError(
      429,
      'AI_RATE_LIMITED',
      `Too many AI requests. ${retryWaitMessage(diagnostics.retryAfterMs)}`,
      diagnostics.retryAfterMs,
    );
  }
  if (status === 400) {
    throw new AppError(502, 'AI_BAD_REQUEST', 'The AI request could not be processed. Please try again.');
  }
  if (status === 408) {
    throw new AppError(504, 'AI_TIMEOUT', 'The AI request took too long. Please try again.');
  }
  throw new AppError(503, 'AI_UNAVAILABLE', 'AI services are temporarily busy. Please try again shortly.');
}

function readResponseText(text: string | null | undefined): string {
  if (!text?.trim()) {
    throw new AppError(502, 'AI_INVALID_RESPONSE', 'Gemini returned an empty response.');
  }
  return text;
}

interface RequestGenerationOptions {
  task: string;
  system: string;
  prompt: string;
  timeoutMs: number;
  numPredict: number;
  signal?: AbortSignal;
  jsonSchema?: Record<string, unknown>;
  onTiming?: (phase: AiTimingPhase, durationMs: number) => void;
}

interface InFlightGeneration {
  controller: AbortController;
  promise: Promise<string>;
  subscribers: number;
  settled: boolean;
}

const inFlightGenerations = new Map<string, InFlightGeneration>();

function generationKey(options: RequestGenerationOptions): string {
  return createHash('sha256').update(JSON.stringify({
    model: env.geminiModel,
    task: options.task,
    system: options.system,
    prompt: options.prompt,
    timeoutMs: options.timeoutMs,
    numPredict: options.numPredict,
    jsonSchema: options.jsonSchema ?? null,
  })).digest('hex');
}

function retryDelayMs(attempt: number, retryAfterMs: number | undefined): number {
  const exponentialCeiling = Math.min(
    env.geminiRetryMaxDelayMs,
    env.geminiRetryBaseDelayMs * (2 ** (attempt - 1)),
  );
  const random = retryTestHooks?.random?.() ?? Math.random();
  const jitteredBackoff = Math.floor(Math.max(0, Math.min(1, random)) * exponentialCeiling);
  return Math.max(retryAfterMs ?? 0, jitteredBackoff);
}

function delayWithAbort(milliseconds: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new AppError(499, 'AI_CANCELLED', 'The AI request was cancelled.'));
  if (retryTestHooks?.sleep) return retryTestHooks.sleep(milliseconds, signal);
  if (milliseconds <= 0) return Promise.resolve();

  return new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, milliseconds);
    const onAbort = () => {
      clearTimeout(timeout);
      signal.removeEventListener('abort', onAbort);
      reject(new AppError(499, 'AI_CANCELLED', 'The AI request was cancelled.'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function reportTiming(
  options: RequestGenerationOptions,
  phase: AiTimingPhase,
  startedAt: number,
): number {
  const durationMs = performance.now() - startedAt;
  options.onTiming?.(phase, durationMs);
  return durationMs;
}

async function performGenerationWithRetry(
  options: RequestGenerationOptions,
  signal: AbortSignal,
): Promise<string> {
  const startedAt = performance.now();
  const fallbackModel = retryTestHooks?.fallbackModel !== undefined
    ? retryTestHooks.fallbackModel
    : env.geminiFallbackModel;
  const hasFallback = Boolean(fallbackModel && fallbackModel !== env.geminiModel);
  const deadlineAt = startedAt + options.timeoutMs;
  const primaryDeadlineAt = hasFallback
    ? startedAt + options.timeoutMs * 0.6
    : deadlineAt;
  const minimumAttemptBudgetMs = Math.min(1000, Math.max(100, options.timeoutMs * 0.1));

  let lastError: unknown;
  let lastDiagnostics: GeminiDiagnostics | undefined;

  for (const [modelIndex, model] of [env.geminiModel, ...(hasFallback ? [fallbackModel!] : [])].entries()) {
    const isFallback = modelIndex > 0;
    const maxAttempts = isFallback
      ? 1
      : (retryTestHooks?.maxRetries ?? env.geminiMaxRetries) + 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (signal.aborted) throw new AppError(499, 'AI_CANCELLED', 'The AI request was cancelled.');
      const requestDeadlineAt = isFallback ? deadlineAt : primaryDeadlineAt;
      const remainingMs = requestDeadlineAt - performance.now();
      if (remainingMs <= 0) {
        if (!isFallback && hasFallback && deadlineAt - performance.now() > 0) {
          console.warn('[gemini] fallback activated', {
            task: options.task,
            primaryModel: env.geminiModel,
            fallbackModel,
            cause: 'primary_budget_exhausted',
            elapsedMs: Math.round(performance.now() - startedAt),
          });
          break;
        }
        throw new AppError(504, 'AI_TIMEOUT', 'The AI request took too long. Please try again.');
      }

      const inferenceStartedAt = performance.now();
      let inferenceDurationMs: number | undefined;
      try {
        const client = geminiClient();
        const config: Record<string, unknown> = {
          temperature: 0.2,
          maxOutputTokens: options.numPredict,
          systemInstruction: options.system,
        };

        if (options.jsonSchema) {
          config.responseMimeType = 'application/json';
          config.responseSchema = options.jsonSchema;
        }

        const response = await runWithTimeout(
          (abortSignal) => {
            const request = {
              model,
              contents: options.prompt,
              config: { ...config, abortSignal },
            };
            return retryTestHooks?.generateContent
              ? retryTestHooks.generateContent(request)
              : client.models.generateContent(request);
          },
          remainingMs,
          signal,
        );
        inferenceDurationMs = reportTiming(
          options,
          isFallback ? 'fallback-inference' : 'primary-inference',
          inferenceStartedAt,
        );

        const text = readResponseText(response.text);
        console.info('[gemini] generation succeeded', {
          task: options.task,
          model,
          primaryModel: env.geminiModel,
          fallbackActivated: isFallback,
          attempt,
          inferenceDurationMs: Math.round(inferenceDurationMs),
          totalDurationMs: Math.round(performance.now() - startedAt),
        });
        return text;
      } catch (error) {
        inferenceDurationMs ??= reportTiming(
            options,
            isFallback ? 'fallback-inference' : 'primary-inference',
            inferenceStartedAt,
          );
        if (error instanceof AppError && error.code === 'AI_CANCELLED') throw error;
        if (error instanceof AppError && error.code === 'AI_TIMEOUT') {
          if (!isFallback && hasFallback && deadlineAt - performance.now() > 0) {
            console.warn('[gemini] fallback activated', {
              task: options.task,
              primaryModel: env.geminiModel,
              fallbackModel,
              cause: 'primary_timeout',
              primaryDurationMs: Math.round(inferenceDurationMs),
              remainingMs: Math.max(0, Math.round(deadlineAt - performance.now())),
            });
            break;
          }
          console.warn('[gemini] generation timed out', {
            task: options.task,
            model,
            phase: isFallback ? 'fallback-inference' : 'primary-inference',
            totalDurationMs: Math.round(performance.now() - startedAt),
            remainingMs: Math.max(0, Math.round(deadlineAt - performance.now())),
            fallbackActivated: isFallback,
          });
          throw error;
        }
        if (error instanceof AppError) throw error;
        lastError = error;
        const diagnostics = geminiDiagnostics(error);
        lastDiagnostics = diagnostics;
        const retryable = isRetryableGeminiFailure(diagnostics);
        const delayMs = retryDelayMs(attempt, diagnostics.retryAfterMs);
        const timeLeftMs = primaryDeadlineAt - performance.now();
        const canFallback = !isFallback
          && hasFallback
          && (
            diagnostics.upstreamStatus === 503
            || (diagnostics.upstreamStatus === 429
              && diagnostics.quotaExhausted
              && diagnostics.quotaScope === 'model')
          );
        const willRetry = retryable
          && attempt < maxAttempts
          && delayMs + minimumAttemptBudgetMs < timeLeftMs;
        const remainingOverallMs = deadlineAt - performance.now();
        const fallbackCanRespectRetryAfter = diagnostics.retryAfterMs === undefined
          || delayMs + minimumAttemptBudgetMs < remainingOverallMs;
        const willFallback = !willRetry && canFallback && fallbackCanRespectRetryAfter;

        logUpstreamFailure(options.task, model, diagnostics, attempt, willRetry, willFallback, {
          phase: isFallback ? 'fallback-inference' : 'primary-inference',
          inferenceDurationMs: Math.round(inferenceDurationMs),
          totalDurationMs: Math.round(performance.now() - startedAt),
        });
        if (willFallback) {
          if (delayMs > 0) {
            const retryStartedAt = performance.now();
            console.info('[gemini] waiting before fallback', {
              task: options.task,
              model,
              retryDelayMs: delayMs,
              retryAfterMs: diagnostics.retryAfterMs ?? null,
              remainingMs: Math.max(0, Math.round(remainingOverallMs)),
            });
            await delayWithAbort(delayMs, signal);
            reportTiming(options, 'retry-delay', retryStartedAt);
          }
          if (deadlineAt <= performance.now()) {
            throw new AppError(504, 'AI_TIMEOUT', 'The AI request took too long. Please try again.');
          }
          console.warn('[gemini] fallback activated', {
            task: options.task,
            primaryModel: env.geminiModel,
            fallbackModel,
            cause: diagnostics.quotaExhausted ? 'model_quota_exhausted' : 'provider_overload',
            upstreamStatus: diagnostics.upstreamStatus ?? null,
            remainingMs: Math.max(0, Math.round(deadlineAt - performance.now())),
          });
          break;
        }
        if (!willRetry) mapGeminiError(error, diagnostics);
        const retryStartedAt = performance.now();
        console.info('[gemini] retry scheduled', {
          task: options.task,
          model,
          attempt,
          retryDelayMs: delayMs,
          retryAfterMs: diagnostics.retryAfterMs ?? null,
          remainingMs: Math.max(0, Math.round(timeLeftMs)),
        });
        await delayWithAbort(delayMs, signal);
        reportTiming(options, 'retry-delay', retryStartedAt);
      }
    }
  }

  if (signal.aborted) throw new AppError(499, 'AI_CANCELLED', 'The AI request was cancelled.');
  if (lastError && lastDiagnostics) mapGeminiError(lastError, lastDiagnostics);
  throw new AppError(503, 'AI_UNAVAILABLE', 'Gemini is temporarily unavailable. Please try again.');
}

function waitForInFlightGeneration(entry: InFlightGeneration, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) return Promise.reject(new AppError(499, 'AI_CANCELLED', 'The AI request was cancelled.'));
  entry.subscribers += 1;
  return new Promise<string>((resolve, reject) => {
    let completed = false;
    const finish = (callback: () => void) => {
      if (completed) return;
      completed = true;
      signal?.removeEventListener('abort', onAbort);
      callback();
    };
    const onAbort = () => finish(() => reject(new AppError(499, 'AI_CANCELLED', 'The AI request was cancelled.')));
    signal?.addEventListener('abort', onAbort, { once: true });
    entry.promise.then(
      (value) => finish(() => resolve(value)),
      (error: unknown) => finish(() => reject(error)),
    );
  }).finally(() => {
    entry.subscribers -= 1;
    if (entry.subscribers === 0 && !entry.settled) entry.controller.abort();
  });
}

async function requestGeneration(options: RequestGenerationOptions): Promise<string> {
  if (options.signal?.aborted) throw new AppError(499, 'AI_CANCELLED', 'The AI request was cancelled.');
  const key = generationKey(options);
  let entry = inFlightGenerations.get(key);
  if (entry?.controller.signal.aborted) {
    if (inFlightGenerations.get(key) === entry) inFlightGenerations.delete(key);
    entry = undefined;
  }
  if (!entry) {
    const controller = new AbortController();
    entry = { controller, promise: Promise.resolve(''), subscribers: 0, settled: false };
    const createdEntry = entry;
    let deadlineExpired = false;
    let deadlineTimer: NodeJS.Timeout | undefined;
    const generation = Promise.resolve()
      .then(() => performGenerationWithRetry(options, controller.signal))
      .catch((error: unknown) => {
        if (deadlineExpired) {
          throw new AppError(504, 'AI_TIMEOUT', 'The AI request took too long. Please try again.');
        }
        throw error;
      });
    const deadline = new Promise<never>((_resolve, reject) => {
      deadlineTimer = setTimeout(() => {
        deadlineExpired = true;
        controller.abort();
        reject(new AppError(504, 'AI_TIMEOUT', 'The AI request took too long. Please try again.'));
      }, options.timeoutMs);
    });
    createdEntry.promise = Promise.race([generation, deadline])
      .finally(() => {
        if (deadlineTimer) clearTimeout(deadlineTimer);
        createdEntry.settled = true;
        if (inFlightGenerations.get(key) === createdEntry) inFlightGenerations.delete(key);
      });
    inFlightGenerations.set(key, createdEntry);
  }
  return waitForInFlightGeneration(entry, options.signal);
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

  const totalStartedAt = performance.now();
  const timeoutMs = getGeminiTaskTimeoutMs(
    options.task,
    options.timeoutMs ?? env.geminiTimeoutMs,
  );
  console.info('[gemini] generation started', {
    task: options.task,
    model: env.geminiModel,
    fallbackConfigured: Boolean(env.geminiFallbackModel && env.geminiFallbackModel !== env.geminiModel),
    timeoutMs,
    maxOutputTokens: options.numPredict ?? 512,
    structuredOutput: true,
    promptCharacters: options.prompt.length,
  });
  const recordTiming = (phase: AiTimingPhase, durationMs: number) => {
    options.onTiming?.(phase, durationMs);
    console.info('[gemini] generation phase timing', {
      task: options.task,
      phase,
      durationMs: Math.round(durationMs),
    });
  };
  const jsonSchema = toGeminiJsonSchema(options.schema);
  const inferenceStartedAt = performance.now();
  const result = await requestGeneration({
    task: options.task,
    system: options.system,
    prompt: options.prompt,
    timeoutMs,
    numPredict: options.numPredict ?? 512,
    signal: options.signal,
    jsonSchema,
    onTiming: recordTiming,
  });
  recordTiming('inference', performance.now() - inferenceStartedAt);

  const parseStartedAt = performance.now();
  let raw: unknown;
  try {
    raw = parseJsonResponse(result);
  } catch (error) {
    console.warn('[gemini] structured generation failed', {
      task: options.task,
      phase: 'json-parse',
      failureClassification: error instanceof AppError ? error.code : 'JSON_PARSE_FAILED',
      totalDurationMs: Math.round(performance.now() - totalStartedAt),
    });
    throw error;
  } finally {
    recordTiming('json-parse', performance.now() - parseStartedAt);
  }

  const validationStartedAt = performance.now();
  const parsed = options.schema.safeParse(raw);
  recordTiming('validation', performance.now() - validationStartedAt);
  if (performance.now() - totalStartedAt >= timeoutMs) {
    console.warn('[gemini] generation deadline exceeded', {
      task: options.task,
      phase: 'validation',
      timeoutMs,
      totalDurationMs: Math.round(performance.now() - totalStartedAt),
    });
    throw new AppError(504, 'AI_TIMEOUT', 'The AI request took too long. Please try again.');
  }
  if (!parsed.success) {
    console.warn('[gemini] structured generation failed', {
      task: options.task,
      phase: 'validation',
      failureClassification: 'ZOD_VALIDATION_FAILED',
      totalDurationMs: Math.round(performance.now() - totalStartedAt),
    });
    throw new AppError(502, 'AI_INVALID_RESPONSE', 'Gemini response did not match the required format.');
  }
  console.info('[gemini] structured generation completed', {
    task: options.task,
    totalDurationMs: Math.round(performance.now() - totalStartedAt),
  });
  return parsed.data;
}

export async function generateText(options: AiTextOptions): Promise<string> {
  if (isTestMockEnabled() && options.mock) return options.mock();

  const totalStartedAt = performance.now();
  const timeoutMs = getGeminiTaskTimeoutMs(
    options.task,
    options.timeoutMs ?? env.geminiTimeoutMs,
  );
  console.info('[gemini] generation started', {
    task: options.task,
    model: env.geminiModel,
    fallbackConfigured: Boolean(env.geminiFallbackModel && env.geminiFallbackModel !== env.geminiModel),
    timeoutMs,
    maxOutputTokens: options.numPredict ?? 256,
    structuredOutput: false,
    promptCharacters: options.prompt.length,
  });
  const recordTiming = (phase: AiTimingPhase, durationMs: number) => {
    options.onTiming?.(phase, durationMs);
    console.info('[gemini] generation phase timing', {
      task: options.task,
      phase,
      durationMs: Math.round(durationMs),
    });
  };
  const result = await requestGeneration({
    task: options.task,
    system: options.system,
    prompt: options.prompt,
    timeoutMs,
    numPredict: options.numPredict ?? 256,
    signal: options.signal,
    onTiming: recordTiming,
  });
  if (performance.now() - totalStartedAt >= timeoutMs) {
    throw new AppError(504, 'AI_TIMEOUT', 'The AI request took too long. Please try again.');
  }
  console.info('[gemini] text generation completed', {
    task: options.task,
    totalDurationMs: Math.round(performance.now() - totalStartedAt),
  });
  return result.trim();
}

export function getAiConfiguration(): { configured: boolean; provider: string; model: string } {
  return {
    configured: Boolean(env.geminiApiKey),
    provider: 'gemini',
    model: env.geminiModel,
  };
}

export function checkAiHealth(): {
  configured: boolean;
  provider: string;
  model: string;
  fallbackModel?: string;
  reachable: boolean;
  generationSuccessful: boolean;
  status: 'not_configured' | 'configured' | 'reachable';
} {
  const configured = Boolean(env.geminiApiKey);
  return {
    configured,
    provider: 'gemini',
    model: env.geminiModel,
    fallbackModel: env.geminiFallbackModel,
    reachable: false,
    generationSuccessful: false,
    status: configured ? 'configured' : 'not_configured',
  };
}