import 'dotenv/config';

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
export const DEFAULT_GEMINI_FALLBACK_MODEL = 'gemini-2.5-flash-lite';

function parsePort(value: string | undefined): number {
  const port = Number(value ?? 4000);
  return Number.isInteger(port) && port > 0 && port <= 65535 ? port : 4000;
}

export function parseGeminiApiKey(value: string | undefined): string {
  const apiKey = value?.trim();
  if (!apiKey) throw new Error('GEMINI_API_KEY is required.');
  if (/\s/.test(apiKey)) throw new Error('GEMINI_API_KEY must not contain whitespace.');
  return apiKey;
}

export function parseGeminiModel(value: string | undefined): string {
  const model = value?.trim() || DEFAULT_GEMINI_MODEL;
  if (!/^[A-Za-z0-9._/-]+$/.test(model)) {
    throw new Error('GEMINI_MODEL must be a valid Gemini model identifier.');
  }
  return model;
}

export function parseGeminiFallbackModel(value: string | undefined): string | undefined {
  const model = value?.trim();
  if (!model) return undefined;
  if (!/^[A-Za-z0-9._/-]+$/.test(model)) {
    throw new Error('GEMINI_FALLBACK_MODEL must be a valid Gemini model identifier.');
  }
  return model;
}

export function parseGeminiTimeout(value: string | undefined): number {
  const timeout = Number(value ?? 45000);
  if (!Number.isInteger(timeout) || timeout <= 0 || timeout > 240_000) {
    throw new Error('GEMINI_TIMEOUT_MS must be an integer between 1 and 240000.');
  }
  return timeout;
}

export function parseGeminiMaxRetries(value: string | undefined): number {
  const retries = Number(value ?? 2);
  return Number.isInteger(retries) && retries >= 0 && retries <= 10 ? retries : 2;
}

export function parseGeminiRetryDelay(value: string | undefined, fallback: number, maximum = false): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) return fallback;
  return maximum ? Math.min(parsed, 60_000) : parsed;
}

function parseOptionalGeminiTimeout(
  value: string | undefined,
  name: string,
  maximumMs: number,
): number | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  const timeout = Number(value);
  if (!Number.isInteger(timeout) || timeout <= 0 || timeout > maximumMs) {
    throw new Error(`${name} must be an integer between 1 and ${maximumMs}.`);
  }
  return timeout;
}

const geminiTaskTimeouts: Record<string, number | undefined> = {
  'roadmap-generation': parseOptionalGeminiTimeout(process.env.GEMINI_ROADMAP_TIMEOUT_MS, 'GEMINI_ROADMAP_TIMEOUT_MS', 240_000),
  'assessment-questions': parseOptionalGeminiTimeout(process.env.GEMINI_ASSESSMENT_TIMEOUT_MS, 'GEMINI_ASSESSMENT_TIMEOUT_MS', 240_000),
  'career-recommendations': parseOptionalGeminiTimeout(process.env.GEMINI_CAREER_TIMEOUT_MS, 'GEMINI_CAREER_TIMEOUT_MS', 150_000),
  'mentor-chat': parseOptionalGeminiTimeout(process.env.GEMINI_CHAT_TIMEOUT_MS, 'GEMINI_CHAT_TIMEOUT_MS', 110_000),
  'interview-questions': parseOptionalGeminiTimeout(process.env.GEMINI_INTERVIEW_TIMEOUT_MS, 'GEMINI_INTERVIEW_TIMEOUT_MS', 220_000),
  'interview-evaluation': parseOptionalGeminiTimeout(process.env.GEMINI_INTERVIEW_TIMEOUT_MS, 'GEMINI_INTERVIEW_TIMEOUT_MS', 220_000),
  'project-recommendations': parseOptionalGeminiTimeout(process.env.GEMINI_PROJECT_TIMEOUT_MS, 'GEMINI_PROJECT_TIMEOUT_MS', 150_000),
  'skill-gap-analysis': parseOptionalGeminiTimeout(process.env.GEMINI_SKILL_GAP_TIMEOUT_MS, 'GEMINI_SKILL_GAP_TIMEOUT_MS', 180_000),
};

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: parsePort(process.env.PORT),
  frontendOrigin: process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173',
  databaseUrl: process.env.DATABASE_URL?.trim() || undefined,
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET?.trim() || undefined,
  geminiApiKey: parseGeminiApiKey(process.env.GEMINI_API_KEY),
  geminiModel: parseGeminiModel(process.env.GEMINI_MODEL),
  geminiFallbackModel: parseGeminiFallbackModel(process.env.GEMINI_FALLBACK_MODEL),
  geminiTimeoutMs: parseGeminiTimeout(process.env.GEMINI_TIMEOUT_MS),
  geminiMaxRetries: parseGeminiMaxRetries(process.env.GEMINI_MAX_RETRIES),
  geminiRetryBaseDelayMs: parseGeminiRetryDelay(process.env.GEMINI_RETRY_BASE_DELAY_MS, 250),
  geminiRetryMaxDelayMs: parseGeminiRetryDelay(process.env.GEMINI_RETRY_MAX_DELAY_MS, 2000, true),
  geminiTaskTimeouts,
  isProduction: (process.env.NODE_ENV ?? 'development') === 'production',
};

export function getGeminiTaskTimeoutMs(task: string, fallbackMs: number): number {
  return env.geminiTaskTimeouts[task] ?? fallbackMs;
}