import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import { config } from './config/index.js';
import { logger } from './shared/logger.js';
import { errorHandler, notFoundHandler } from './shared/http/errorHandler.js';
import { createIdentity } from './modules/identity/index.js';

/**
 * @param {object} [options]
 * @param {() => Date} [options.clock]  current time; tests pass a controllable clock
 */
export function createApp({ clock = () => new Date() } = {}) {
  const app = express();
  const identity = createIdentity({
    jwtSecret: config.JWT_SECRET,
    clock,
    production: config.NODE_ENV === 'production',
    corsOrigin: config.CORS_ORIGIN,
  });

  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY);
  app.use(helmet());
  app.use(cors({ origin: config.CORS_ORIGIN, credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(pinoHttp({ logger }));

  app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  app.use('/api/auth', identity.authRouter);
  // Module routes are added here as each module is built. They receive
  // identity.requireAuth and identity.requirePermission.

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
