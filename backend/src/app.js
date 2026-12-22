import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { pinoHttp } from 'pino-http';
import { config } from './config/index.js';
import { logger } from './shared/logger.js';
import { errorHandler, notFoundHandler } from './shared/http/errorHandler.js';

// Builds the Express app without starting it, so tests can use it directly.
export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: config.CORS_ORIGIN, credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(pinoHttp({ logger }));

  app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  // Module routes are mounted here as each module is built, e.g.
  // app.use('/api/claims', claimsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
