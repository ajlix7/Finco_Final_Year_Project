import pino from 'pino';
import { config } from '../config/index.js';

// passwords, session cookies or tokens arent logged
export const logger = pino({
  level: config.NODE_ENV === 'test' ? 'silent' : config.LOG_LEVEL,
  redact: [
    'req.headers.authorization',
    'req.headers.cookie',
    'res.headers["set-cookie"]',
    '*.password',
    '*.passwordHash',
  ],
});
