// Enables deterministic fixtures only in automated test processes.
process.env.AI_TEST_MOCK = 'true';
process.env.NODE_ENV = 'test';
process.env.GEMINI_API_KEY ??= 'test-only-gemini-key';
process.env.GEMINI_MODEL ??= 'gemini-3.8-flash';

export {};