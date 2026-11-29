import { GoogleGenAI } from '@google/genai';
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

export function setGeminiClientForTesting(client: GeminiClientLike | undefined): void {
  testClient = client;
  if (!client) cachedClient = undefined;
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

function upstreamStatus(error: unknown): number | undefined {
  if (!isRecord(error)) return undefined;
  const status = error.status ?? error.statusCode;
  if (typeof status === 'number') return status;
  if (typeof status === 'string' && /^\d{3}$/.test(status)) return Number(status);
  return undefined;
}

function mapGeminiError(error: unknown): never {
  if (error instanceof AppError) throw error;
  const status = upstreamStatus(error);
  if (status === 401 || status === 403) {
    throw new AppError(503, 'AI_AUTH_FAILED', 'Gemini rejected the configured API credentials.');
  }
  if (status === 404) {
    throw new AppError(503, 'AI_MODEL_UNAVAILABLE', 'The configured Gemini model is unavailable.');
  }
  if (status === 429) {
    throw new AppError(503, 'AI_RATE_LIMITED', 'Gemini is receiving too many requests. Please retry shortly.');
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

async function requestGeneration(options: {
  task: string;
  system: string;
  prompt: string;
  timeoutMs: number;
  numPredict: number;
  signal?: AbortSignal;
  jsonSchema?: Record<string, unknown>;
}): Promise<string> {
  const startedAt = performance.now();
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
        httpOptions: { timeout: options.timeoutMs, retryOptions: { attempts: 1 } },
      },
    }), options.timeoutMs, options.signal);
    return readResponseText(response);
  } catch (error) {
    mapGeminiError(error);
  } finally {
    console.info('[gemini] generation completed', {
      task: options.task,
      model: env.geminiModel,
      elapsedMs: Math.round(performance.now() - startedAt),
    });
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
