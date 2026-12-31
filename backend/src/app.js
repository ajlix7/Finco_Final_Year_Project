import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { pinoHttp } from 'pino-http';
import { rateLimit } from 'express-rate-limit';
import { config } from './config/index.js';
import { configureTransport } from './https.js';
import { approveAction, approverRoles } from './modules/approvals/index.js';
import { login, logout, protectedAction, staffRoles } from './modules/identity/index.js';
import { pool, withTransaction } from './shared/db/pool.js';
import { logger } from './shared/logger.js';
import { errorHandler, notFoundHandler } from './shared/http/errorHandler.js';

// Builds the Express app without starting it, so tests can use it directly.
export function createApp({
  database = pool,
  transaction = withTransaction,
  postApproved,
  readOverBudget,
  transport = config,
} = {}) {
  const app = express();

  app.disable('x-powered-by');
  configureTransport(app, transport);
  app.use(helmet());
  app.use(cors({ origin: config.CORS_ORIGIN, credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(pinoHttp({ logger }));

  app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // Only health and login are public. Every business action declares its roles.
  app.post(
    '/api/auth/login',
    rateLimit({
      windowMs: 60_000,
      limit: 10,
      skipSuccessfulRequests: true,
      message: { error: { code: 'RATE_LIMITED', message: 'Please try again later' } },
    }),
    async (req, res) => {
      res.json(await login(database, transaction, req.body));
    },
  );
  // All remaining /api paths terminate here. No fall-through to unguarded
  // routers. Only explicitly interactive operations refresh the idle timer.
  const api = express.Router();
  const session = (_db, { id, role }) => ({ id, role });
  const approveClaim = approveAction('claim', postApproved, readOverBudget);
  const routes = [
    ['get', '/auth/session', staffRoles, session],
    ['post', '/auth/logout', staffRoles, logout],
    ['post', '/claims/:id/approve', approverRoles, approveClaim, true],
    ['post', '/bills/:id/approve', approverRoles, approveAction('bill', postApproved), true],
  ];
  for (const [method, path, roles, action, interactive] of routes) {
    api[method](path, protectedAction(transaction, roles, action, interactive));
  }
  app.use('/api', api, notFoundHandler);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
