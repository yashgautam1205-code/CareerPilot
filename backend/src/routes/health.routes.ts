import { Router } from 'express';
import { connectDatabase } from '../config/database.js';
import { checkAiHealth, getAiConfiguration } from '../services/ai-provider.js';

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

healthRouter.get('/ollama', async (_req, res) => {
  const status = await checkAiHealth();
  const available = status.reachable && status.modelAvailable;
  res.status(available ? 200 : 503).json({
    success: available,
    message: available
      ? 'Local Ollama service and model are available'
      : status.reachable
        ? 'Ollama is responding but the configured model is unavailable'
        : 'The local Ollama service is unavailable',
    data: {
      configured: status.configured,
      reachable: status.reachable,
      modelAvailable: status.modelAvailable,
      model: status.model,
      status: available ? 'healthy' : 'unavailable',
    },
  });
});

healthRouter.get('/integrations', async (_req, res) => {
  const database = await connectDatabase();
  const ollama = await checkAiHealth();
  const ai = getAiConfiguration();
  const aiAvailable = ollama.reachable && ollama.modelAvailable;

  res.status(database.connected && aiAvailable ? 200 : 503).json({
    success: database.connected && aiAvailable,
    message: 'Integration status',
    data: {
      status: database.connected && aiAvailable ? 'healthy' : 'partial',
      database: {
        configured: database.configured,
        connected: database.connected,
      },
      ai: {
        configured: ai.configured,
        provider: ai.provider,
        model: ai.model,
        reachable: ollama.reachable,
        modelAvailable: ollama.modelAvailable,
      },
    },
  });
});
