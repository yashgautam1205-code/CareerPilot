import type { Server } from 'node:http';
import { app } from './app.js';
import { env } from './config/env.js';
import { disconnectDatabase } from './config/database.js';

const server: Server = app.listen(env.port, () => {
  console.log(`CareerPilot AI API listening on port ${env.port}`);
});

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}; shutting down gracefully.`);

  server.close(async (error) => {
    if (error) console.error('HTTP server shutdown failed.');
    await disconnectDatabase();
    process.exit(error ? 1 : 0);
  });

  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
