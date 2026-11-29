import 'dotenv/config';

export const DEFAULT_OPENROUTER_MODEL = 'liquid/lfm-3-1.7b:free';

function parsePort(value: string | undefined): number {
  const port = Number(value ?? 4000);
  return Number.isInteger(port) && port > 0 && port <= 65535 ? port : 4000;
}

export function parseOpenRouterApiKey(value: string | undefined): string {
  const apiKey = value?.trim();
  if (!apiKey) throw new Error('OPENROUTER_API_KEY is required.');
  if (/\s/.test(apiKey)) throw new Error('OPENROUTER_API_KEY must not contain whitespace.');
  return apiKey;
}

export function parseOpenRouterModel(value: string | undefined): string {
  const model = value?.trim() || DEFAULT_OPENROUTER_MODEL;
  if (!/^[A-Za-z0-9._/:+-]+$/.test(model)) {
    throw new Error('OPENROUTER_MODEL must be a valid OpenRouter model identifier.');
  }
  return model;
}

export function parseOpenRouterTimeout(value: string | undefined): number {
  const timeout = Number(value ?? 45000);
  return Number.isInteger(timeout) && timeout > 0 ? timeout : 45000;
}

export function parseOpenRouterMaxRetries(value: string | undefined): number {
  const retries = Number(value ?? 2);
  return Number.isInteger(retries) && retries >= 0 && retries <= 10 ? retries : 2;
}

export function parseOpenRouterSiteUrl(value: string | undefined): string | undefined {
  const url = value?.trim();
  if (!url) return undefined;
  try {
    new URL(url);
    return url;
  } catch {
    throw new Error('OPENROUTER_SITE_URL must be a valid URL.');
  }
}

export function parseOpenRouterAppName(value: string | undefined): string | undefined {
  const name = value?.trim();
  if (!name) return undefined;
  if (name.length > 100) throw new Error('OPENROUTER_APP_NAME must be 100 characters or fewer.');
  return name;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: parsePort(process.env.PORT),
  frontendOrigin: process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173',
  databaseUrl: process.env.DATABASE_URL?.trim() || undefined,
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET?.trim() || undefined,
  openRouterApiKey: parseOpenRouterApiKey(process.env.OPENROUTER_API_KEY),
  openRouterModel: parseOpenRouterModel(process.env.OPENROUTER_MODEL),
  openRouterTimeoutMs: parseOpenRouterTimeout(process.env.OPENROUTER_TIMEOUT_MS),
  openRouterMaxRetries: parseOpenRouterMaxRetries(process.env.OPENROUTER_MAX_RETRIES),
  openRouterSiteUrl: parseOpenRouterSiteUrl(process.env.OPENROUTER_SITE_URL),
  openRouterAppName: parseOpenRouterAppName(process.env.OPENROUTER_APP_NAME),
  isProduction: (process.env.NODE_ENV ?? 'development') === 'production',
};