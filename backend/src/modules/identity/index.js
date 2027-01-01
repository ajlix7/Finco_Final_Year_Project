// identity module: Users, roles, sign-in and sessions, staff records (FR-01, FR-11, NFR-05).
//
// This file is the module's public interface. Other modules may import
// only from here, never from this module's inner files.
import { createAuthMiddleware } from './middleware.js';
import { createAuthRouter } from './routes.js';
import { createSessionService } from './sessions.js';

/**
 * Builds the sign-in and authorization pieces. Other modules receive
 * requireAuth and requirePermission from app.js when their routes are added.
 *
 * @param {object} options
 * @param {string} options.jwtSecret
 * @param {() => Date} options.clock      injectable for tests
 * @param {boolean} options.production    cross-site cookie settings
 * @param {string} options.corsOrigin     the frontend's address
 */
export function createIdentity({ jwtSecret, clock, production, corsOrigin }) {
  const sessions = createSessionService({
    secretKey: new TextEncoder().encode(jwtSecret),
    clock,
  });
  const { requireAuth, requirePermission } = createAuthMiddleware(sessions);
  const authRouter = createAuthRouter({ sessions, requireAuth, production, corsOrigin });
  return { authRouter, requireAuth, requirePermission, sessions };
}

export { ROLES, PERMISSIONS, can, permissionsFor } from './permissions.js';
export { hashPassword, checkNewPassword, BCRYPT_COST } from './passwords.js';
