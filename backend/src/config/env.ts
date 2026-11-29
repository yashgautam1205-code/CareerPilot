import 'dotenv/config';

export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-20b';

function parsePort(value: string | undefined): number {
  const port = Number(value ?? 4000);
  return Number.isInteger(port) && port > 0 && port <= 65535 ? port : 4000;
}

export function parseGroqApiKey(value: string | undefined): string {
  const apiKey = value?.trim();
  if (!apiKey) throw new Error('GROQ_API_KEY is required.');
  if (/\s/.test(apiKey)) throw new Error('GROQ_API_KEY must not contain whitespace.');
  return apiKey;
}

export function parseGroqModel(value: string | undefined): string {
  const model = value?.trim() || DEFAULT_GROQ_MODEL;
  if (!/^[A-Za-z0-9._/-]+$/.test(model)) {
    throw new Error('GROQ_MODEL must be a valid Groq model identifier.');
  }
  return model;
}

export function parseGroqTimeout(value: string | undefined): number {
  const timeout = Number(value ?? 30000);
  return Number.isInteger(timeout) && timeout > 0 ? timeout : 30000;
}

export function parseGroqMaxRetries(value: string | undefined): number {
  const retries = Number(value ?? 2);
  return Number.isInteger(retries) && retries >= 0 && retries <= 10 ? retries : 2;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: parsePort(process.env.PORT),
  frontendOrigin: process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173',
  databaseUrl: process.env.DATABASE_URL?.trim() || undefined,
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET?.trim() || undefined,
  groqApiKey: parseGroqApiKey(process.env.GROQ_API_KEY),
  groqModel: parseGroqModel(process.env.GROQ_MODEL),
  groqTimeoutMs: parseGroqTimeout(process.env.GROQ_TIMEOUT_MS),
  groqMaxRetries: parseGroqMaxRetries(process.env.GROQ_MAX_RETRIES),
  isProduction: (process.env.NODE_ENV ?? 'development') === 'production',
};