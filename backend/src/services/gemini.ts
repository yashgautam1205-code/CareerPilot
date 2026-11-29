import { GoogleGenAI } from '@google/genai';
import { createHash } from 'node:crypto';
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

interface GeminiGenerateConfig {
  systemInstruction: string;
  temperature: number;
  maxOutputTokens: number;
  responseMimeType?: string;
  responseJsonSchema?: Record<string, unknown>;
  abortSignal: AbortSignal;
  httpOptions: { timeout: number; retryOptions: { attempts: number } };
}

interface GeminiResponse {
  text?: string | null;
  candidates?: Array<{ finishReason?: string | null }>;
  promptFeedback?: { blockReason?: string | null };
}

interface GeminiDiagnostics {
  upstreamStatus?: number;
  providerCode?: string | number;
  providerStatus?: string;
  reason?: string;
  quotaMetric?: string;
  retryAfterMs?: number;
  quotaExhausted: boolean;
  providerMessage?: string;
}

export interface GeminiClientLike {
  models: {
    generateContent(parameters: {
      model: string;
      contents: string;
      config: GeminiGenerateConfig;
    }): Promise<GeminiResponse>;
  };
}

let cachedClient: GeminiClientLike | undefined;
let testClient: GeminiClientLike | undefined;

const MAX_GENERATION_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 250;
const RETRY_MAX_DELAY_MS = 2000;

interface GeminiRetryTestHooks {
  sleep?: (milliseconds: number, signal: AbortSignal) => Promise<void>;
  random?: () => number;
}

let retryTestHooks: GeminiRetryTestHooks | undefined;

export function setGeminiClientForTesting(client: GeminiClientLike | undefined): void {
  testClient = client;
  if (!client) cachedClient = undefined;
}

export function setGeminiRetryHooksForTesting(hooks: GeminiRetryTestHooks | undefined): void {
  retryTestHooks = hooks;
}

function geminiClient(): GeminiClientLike {
  if (testClient) return testClient;
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey: env.geminiApiKey,
      httpOptions: { retryOptions: { attempts: 1 } },
    }) as unknown as GeminiClientLike;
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
  const abortFromCaller = () => controller.abort();
  callerSignal?.addEventListener('abort', abortFromCaller, { once: true });

  try {
    return await Promise.race([
      operation(controller.signal),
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
    callerSignal?.removeEventListener('abort', abortFromCaller);
  }
}

function numericStatus(error: unknown): number | undefined {
  if (!isRecord(error)) return undefined;
  const status = error.status ?? error.statusCode;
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

function parseProviderBody(error: unknown): Record<string, unknown> | undefined {
  if (!isRecord(error)) return undefined;
  const candidates: unknown[] = [error.error, error.body];
  if (typeof error.message === 'string') {
    const jsonStart = error.message.indexOf('{');
    if (jsonStart >= 0) candidates.push(error.message.slice(jsonStart));
  }

  for (const candidate of candidates) {
    let parsed = candidate;
    if (typeof parsed === 'string') {
      try {
        parsed = JSON.parse(parsed) as unknown;
      } catch {
        continue;
      }
    }
    if (!isRecord(parsed)) continue;
    return isRecord(parsed.error) ? parsed.error : parsed;
  }
  return undefined;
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
  if (!isRecord(error) || !isRecord(error.headers)) return undefined;
  const headers = error.headers;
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

function safeModelName(): string {
  return env.geminiApiKey && env.geminiModel.includes(env.geminiApiKey) ? '[redacted]' : env.geminiModel;
}

function geminiDiagnostics(error: unknown): GeminiDiagnostics {
  const body = parseProviderBody(error);
  const providerCodeValue = body?.code;
  const providerCode = typeof providerCodeValue === 'number'
    ? providerCodeValue
    : safeDiagnosticToken(providerCodeValue);
  const providerStatus = safeDiagnosticToken(body?.status);
  const reason = safeDiagnosticToken(findDiagnosticValue(body, new Set(['reason'])));
  const quotaMetric = safeDiagnosticToken(findDiagnosticValue(body, new Set(['quotaMetric', 'quota_metric', 'metricName', 'metric_name'])));
  const retryInfoValue = findDiagnosticValue(body, new Set(['retryDelay', 'retry_delay']));
  const retryInfo = parseRetryDelay(retryInfoValue);
  const message = typeof body?.message === 'string' ? body.message : '';
  const phraseRetry = parseRetryDelay(message);
  const headerRetry = responseRetryAfter(error);
  const hasRetryHint = headerRetry !== undefined || retryInfoValue !== undefined || phraseRetry !== undefined;
  const status = numericStatus(error) ?? (typeof providerCodeValue === 'number' ? providerCodeValue : undefined);
  const normalizedReason = reason?.toLowerCase().replace(/[^a-z]/g, '') ?? '';
  const explicitQuotaExhaustion = status === 402
    || normalizedReason.includes('quotaexhaust')
    || /billing|spend cap|prepay|daily quota|quota.{0,40}(?:billing|exhausted|depleted)|(?:exhausted|depleted).{0,40}quota/i.test(message);
  const retryAfterMs = Math.max(
    headerRetry ?? 0,
    retryInfo ?? 0,
    phraseRetry ?? 0,
  );
  const quotaExhausted = (status === 429 || status === 402) && explicitQuotaExhaustion;

  return {
    upstreamStatus: status,
    providerCode,
    providerStatus,
    reason,
    quotaMetric,
    retryAfterMs: hasRetryHint ? retryAfterMs : undefined,
    quotaExhausted,
    providerMessage: message,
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
): void {
  console.warn('[gemini] upstream request failed', {
    task,
    model,
    upstreamStatus: diagnostics.upstreamStatus ?? null,
    upstreamCode: diagnostics.providerCode ?? diagnostics.upstreamStatus ?? null,
    providerStatus: diagnostics.providerStatus ?? null,
    reason: diagnostics.reason ?? null,
    quotaMetric: diagnostics.quotaMetric ?? null,
    retryAfterMs: diagnostics.retryAfterMs ?? null,
    attempt,
    willRetry,
  });
}

function mapGeminiError(error: unknown, diagnostics = geminiDiagnostics(error)): never {
  if (error instanceof AppError) throw error;
  const status = diagnostics.upstreamStatus;
  if ((status === 429 || status === 402) && diagnostics.quotaExhausted) {
    throw new AppError(
      status,
      'AI_QUOTA_EXHAUSTED',
      'Gemini reports that the available quota for this project or model is exhausted. Check Google AI Studio usage, rate limits, and billing before retrying.',
    );
  }
  if (status === 401 || status === 403) {
    throw new AppError(503, 'AI_AUTH_FAILED', 'Gemini rejected the configured API credentials. Check the backend API key configuration.');
  }
  if (status === 404) {
    throw new AppError(503, 'AI_MODEL_UNAVAILABLE', 'The configured Gemini model is unavailable.');
  }
  if (status === 429) {
    throw new AppError(429, 'AI_RATE_LIMITED', 'Gemini is still rate-limiting requests. Please wait before retrying; if this continues, review the project quota and billing.');
  }
  if (status === 400) {
    throw new AppError(502, 'AI_BAD_REQUEST', 'Gemini rejected the generation request.');
  }
  if (status === 408) {
    throw new AppError(504, 'AI_TIMEOUT', 'Gemini request took too long. Please try again.');
  }
  throw new AppError(503, 'AI_UNAVAILABLE', 'Gemini is temporarily unavailable. Please try again.');
}

function readResponseText(response: GeminiResponse): string {
  if (response.promptFeedback?.blockReason) {
    throw new AppError(502, 'AI_CONTENT_BLOCKED', 'Gemini could not complete this request. Please revise it and try again.');
  }

  const finishReason = response.candidates?.[0]?.finishReason?.toUpperCase();
  if (finishReason === 'MAX_TOKENS') {
    throw new AppError(502, 'AI_TOKEN_LIMIT', 'Gemini reached its response limit before finishing. Please try a shorter request.');
  }
  if (finishReason && !['STOP', 'FINISH_REASON_UNSPECIFIED'].includes(finishReason)) {
    throw new AppError(502, 'AI_INCOMPLETE_RESPONSE', 'Gemini did not finish its response. Please retry.');
  }

  let text: string | null | undefined;
  try {
    text = response.text;
  } catch {
    text = undefined;
  }
  if (typeof text !== 'string' || !text.trim()) {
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
  const exponentialCeiling = Math.min(RETRY_MAX_DELAY_MS, RETRY_BASE_DELAY_MS * (2 ** (attempt - 1)));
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

async function performGenerationWithRetry(
  options: RequestGenerationOptions,
  signal: AbortSignal,
): Promise<string> {
  const startedAt = performance.now();
  for (let attempt = 1; attempt <= MAX_GENERATION_ATTEMPTS; attempt += 1) {
    if (signal.aborted) throw new AppError(499, 'AI_CANCELLED', 'The AI request was cancelled.');
    const remainingMs = options.timeoutMs - (performance.now() - startedAt);
    if (remainingMs <= 0) throw new AppError(504, 'AI_TIMEOUT', 'Gemini request took too long. Please try again.');

    try {
      const response = await runWithTimeout((abortSignal) => geminiClient().models.generateContent({
        model: env.geminiModel,
        contents: options.prompt,
        config: {
          systemInstruction: options.system,
          temperature: 0.2,
          maxOutputTokens: options.numPredict,
          ...(options.jsonSchema
            ? { responseMimeType: 'application/json', responseJsonSchema: options.jsonSchema }
            : {}),
          abortSignal,
          httpOptions: { timeout: remainingMs, retryOptions: { attempts: 1 } },
        },
      }), remainingMs, signal);
      const text = readResponseText(response);
      console.info('[gemini] generation succeeded', {
        task: options.task,
        model: safeModelName(),
        attempts: attempt,
        elapsedMs: Math.round(performance.now() - startedAt),
      });
      return text;
    } catch (error) {
      if (error instanceof AppError) throw error;
      const diagnostics = geminiDiagnostics(error);
      const retryable = isRetryableGeminiFailure(diagnostics);
      const delayMs = retryDelayMs(attempt, diagnostics.retryAfterMs);
      const timeLeftMs = options.timeoutMs - (performance.now() - startedAt);
      const willRetry = retryable && attempt < MAX_GENERATION_ATTEMPTS && delayMs < timeLeftMs;
      logUpstreamFailure(options.task, safeModelName(), diagnostics, attempt, willRetry);
      if (!willRetry) mapGeminiError(error, diagnostics);
      await delayWithAbort(delayMs, signal);
    }
  }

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
    createdEntry.promise = Promise.resolve()
      .then(() => performGenerationWithRetry(options, controller.signal))
      .finally(() => {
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

  const jsonSchema = toGeminiJsonSchema(options.schema);
  const inferenceStartedAt = performance.now();
  const result = await requestGeneration({
    task: options.task,
    system: options.system,
    prompt: options.prompt,
    timeoutMs: options.timeoutMs ?? 90_000,
    numPredict: options.numPredict ?? 512,
    signal: options.signal,
    jsonSchema,
  });
  options.onTiming?.('inference', performance.now() - inferenceStartedAt);

  const parseStartedAt = performance.now();
  let raw: unknown;
  try {
    raw = parseJsonResponse(result);
  } finally {
    options.onTiming?.('json-parse', performance.now() - parseStartedAt);
  }

  const validationStartedAt = performance.now();
  const parsed = options.schema.safeParse(raw);
  options.onTiming?.('validation', performance.now() - validationStartedAt);
  if (!parsed.success) {
    throw new AppError(502, 'AI_INVALID_RESPONSE', 'Gemini response did not match the required format.');
  }
  return parsed.data;
}

export async function generateText(options: AiTextOptions): Promise<string> {
  if (isTestMockEnabled() && options.mock) return options.mock();

  const result = await requestGeneration({
    task: options.task,
    system: options.system,
    prompt: options.prompt,
    timeoutMs: options.timeoutMs ?? 60_000,
    numPredict: options.numPredict ?? 256,
    signal: options.signal,
  });
  return result.trim();
}

export function getAiConfiguration(): { configured: boolean; provider: string; model: string } {
  return { configured: Boolean(env.geminiApiKey), provider: 'gemini', model: env.geminiModel };
}

export function checkAiHealth(): { configured: boolean; provider: string; model: string } {
  return getAiConfiguration();
}
