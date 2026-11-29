import 'dotenv/config';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';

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

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: parsePort(process.env.PORT),
  frontendOrigin: process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173',
  databaseUrl: process.env.DATABASE_URL?.trim() || undefined,
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET?.trim() || undefined,
  geminiApiKey: parseGeminiApiKey(process.env.GEMINI_API_KEY),
  geminiModel: parseGeminiModel(process.env.GEMINI_MODEL),
  isProduction: (process.env.NODE_ENV ?? 'development') === 'production',
};
