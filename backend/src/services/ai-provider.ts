import { env } from '../config/env.js';
import { AppError } from '../utils/app-error.js';
import {
  generateStructured as generateOllamaStructured,
  generateText as generateOllamaText,
  getAiConfiguration as getOllamaConfiguration,
  getOllamaStatus,
  type AiGenerationOptions,
  type AiTextOptions,
} from './ollama.js';

export type { AiGenerationOptions, AiTextOptions } from './ollama.js';

function assertOllamaProvider(): void {
  if (env.aiProvider !== 'ollama') {
    throw new AppError(503, 'AI_PROVIDER_UNAVAILABLE', 'Only the local Ollama provider is supported.');
  }
}

export function generateStructured<T>(options: AiGenerationOptions<T>): Promise<T> {
  assertOllamaProvider();
  return generateOllamaStructured(options);
}

export function generateText(options: AiTextOptions): Promise<string> {
  assertOllamaProvider();
  return generateOllamaText(options);
}

export function getAiConfiguration(): { configured: boolean; provider: string; model: string } {
  assertOllamaProvider();
  return getOllamaConfiguration();
}

export function checkAiHealth() {
  assertOllamaProvider();
  return getOllamaStatus();
}
