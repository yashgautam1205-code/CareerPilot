import { Router } from 'express';
import { connectDatabase } from '../config/database.js';
import { checkAiHealth } from '../services/gemini.js';

export const healthRouter = Router();

healthRouter.get('/', (_req, res) => {
  res.json({
    success: true,
    message: 'CareerPilot AI backend is healthy',
    data: { service: 'careerpilot-ai-api', status: 'healthy' },
  });
});

healthRouter.get('/database', async (_req, res) => {
  const status = await connectDatabase();
  res.status(status.connected ? 200 : 503).json({
    success: status.connected,
    message: status.connected
      ? 'PostgreSQL connection is healthy'
      : status.configured
        ? 'PostgreSQL is configured but unavailable'
        : 'PostgreSQL is not configured',
    data: {
      configured: status.configured,
      connected: status.connected,
      status: status.connected ? 'healthy' : status.configured ? 'disconnected' : 'not_configured',
    },
  });
});

healthRouter.get('/ai', (_req, res) => {
  const status = checkAiHealth();
  res.status(status.configured ? 200 : 503).json({
    success: status.configured,
    message: status.configured
      ? 'Gemini is configured; reachability is checked during generation'
      : 'Gemini is not configured',
    data: {
      configured: status.configured,
      provider: status.provider,
      model: status.model,
      fallbackModel: status.fallbackModel,
      reachable: status.reachable,
      generationSuccessful: status.generationSuccessful,
      status: status.status,
    },
  });
});

healthRouter.get('/integrations', async (_req, res) => {
  const database = await connectDatabase();
  const ai = checkAiHealth();

  res.status(database.connected && ai.configured ? 200 : 503).json({
    success: database.connected && ai.configured,
    message: 'Integration status',
    data: {
      status: database.connected && ai.configured ? 'healthy' : 'partial',
      database: {
        configured: database.configured,
        connected: database.connected,
      },
      ai: {
        configured: ai.configured,
        provider: ai.provider,
        model: ai.model,
      },
    },
  });
});
