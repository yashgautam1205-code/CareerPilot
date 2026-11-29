// Enables deterministic fixtures only in automated test processes.
process.env.AI_TEST_MOCK = 'true';
process.env.NODE_ENV = 'test';
process.env.OPENROUTER_API_KEY ??= 'test-only-openrouter-key';
process.env.OPENROUTER_MODEL ??= 'liquid/lfm-3-1.7b:free';

export {};