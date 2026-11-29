import 'dotenv/config';

function parsePort(value: string | undefined): number {
  const port = Number(value ?? 4000);
  return Number.isInteger(port) && port > 0 && port <= 65535 ? port : 4000;
}

function parseAiProvider(value: string | undefined): 'ollama' {
  const provider = value?.trim().toLowerCase() || 'ollama';
  if (provider !== 'ollama') {
    throw new Error('AI_PROVIDER must be "ollama". External AI providers are not supported.');
  }
  return provider;
}

function parseOllamaBaseUrl(value: string | undefined): string {
  const configured = value?.trim() || 'http://localhost:11434';
  let url: URL;
  try {
    url = new URL(configured);
  } catch {
    throw new Error('OLLAMA_BASE_URL must be a valid local HTTP URL.');
  }

  const localHosts = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
  if (
    url.protocol !== 'http:'
    || !localHosts.has(url.hostname.toLowerCase())
    || url.username
    || url.password
    || url.pathname !== '/'
    || url.search
    || url.hash
  ) {
    throw new Error('OLLAMA_BASE_URL must point to a local Ollama HTTP service.');
  }
  return url.origin;
}

function parseOllamaContext(value: string | undefined): number {
  const context = Number(value ?? 2048);
  return Number.isInteger(context) && context >= 1024 && context <= 8192 ? context : 2048;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: parsePort(process.env.PORT),
  frontendOrigin: process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173',
  databaseUrl: process.env.DATABASE_URL?.trim() || undefined,
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET?.trim() || undefined,
  aiProvider: parseAiProvider(process.env.AI_PROVIDER),
  ollamaBaseUrl: parseOllamaBaseUrl(process.env.OLLAMA_BASE_URL),
  ollamaModel: process.env.OLLAMA_MODEL?.trim() || 'llama3.1:8b',
  ollamaKeepAlive: process.env.OLLAMA_KEEP_ALIVE?.trim() || '30s',
  ollamaNumCtx: parseOllamaContext(process.env.OLLAMA_NUM_CTX),
  isProduction: (process.env.NODE_ENV ?? 'development') === 'production',
};
