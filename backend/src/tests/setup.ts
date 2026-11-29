// Enables deterministic fixtures only in automated test processes.
process.env.AI_TEST_MOCK = 'true';
process.env.NODE_ENV = 'test';
process.env.GROQ_API_KEY ??= 'test-only-groq-key';

export {};
