import { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { AppError } from '../../shared/errors/AppError.js';
import { permissionsFor } from './permissions.js';
import { publicUser } from './sessions.js';
import { ACCESS_TOKEN_SECONDS, ABSOLUTE_LIMIT_MS } from './tokens.js';
import { logSignIn } from './signInLog.js';

export const REFRESH_COOKIE = 'finco_rt';
const COOKIE_PATH = '/api/auth';
// Any non-simple header forces a CORS preflight, so other sites cannot send it.
const CSRF_HEADER = 'x-requested-with';
const CSRF_VALUE = 'fincoerp';

const emailOf = (req) =>
  typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 254) : '';

/**
 * /api/auth routes: login, refresh, logout, me, change-password.
 * Cross-site cookie settings in production (frontend on Vercel, API on Render).
 */
export function createAuthRouter({ sessions, requireAuth, production, corsOrigin }) {
  const router = Router();

  const cookieOptions = {
    httpOnly: true,
    secure: production,
    sameSite: production ? 'none' : 'lax',
    path: COOKIE_PATH,
  };

  function sendSession(res, session) {
    res.cookie(REFRESH_COOKIE, session.refreshToken, {
      ...cookieOptions,
      maxAge: ABSOLUTE_LIMIT_MS,
    });
    res.json({
      accessToken: session.accessToken,
      expiresIn: ACCESS_TOKEN_SECONDS,
      user: publicUser(session.user),
    });
  }

  // The refresh and logout endpoints rely on the cookie, so they need the
  // custom header and, when the browser sends one, a matching Origin.
  function checkCsrf(req, _res, next) {
    const origin = req.get('origin');
    if (req.get(CSRF_HEADER) !== CSRF_VALUE || (origin && origin !== corsOrigin)) {
      return next(new AppError(403, 'FORBIDDEN', 'Request not allowed'));
    }
    next();
  }

  // 5 failed attempts per 15 minutes for each email and IP address.
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? '')}|${emailOf(req)}`,
    handler: async (req, res) => {
      await logSignIn({
        email: emailOf(req),
        ip: req.ip,
        userAgent: req.get('user-agent'),
        outcome: 'rate_limited',
      });
      res.status(429).json({
        error: { code: 'TOO_MANY_ATTEMPTS', message: 'Too many attempts. Try again later' },
      });
    },
  });

  router.post('/login', loginLimiter, async (req, res) => {
    const session = await sessions.login({
      email: req.body?.email,
      password: req.body?.password,
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });
    sendSession(res, session);
  });

  router.post('/refresh', checkCsrf, async (req, res) => {
    sendSession(res, await sessions.refresh(req.cookies?.[REFRESH_COOKIE]));
  });

  router.post(
    '/logout',
    checkCsrf,
    requireAuth({ allowPasswordChangePending: true }),
    async (req, res) => {
      await sessions.logout(req.user.sessionId);
      res.clearCookie(REFRESH_COOKIE, cookieOptions);
      res.status(204).end();
    },
  );

  router.get('/me', requireAuth({ allowPasswordChangePending: true }), (req, res) => {
    res.json({ user: publicUser(req.user), permissions: permissionsFor(req.user.role) });
  });

  router.post(
    '/change-password',
    requireAuth({ allowPasswordChangePending: true }),
    async (req, res) => {
      const session = await sessions.changePassword(req.user, {
        currentPassword: req.body?.currentPassword,
        newPassword: req.body?.newPassword,
      });
      sendSession(res, session);
    },
  );

  return router;
}
