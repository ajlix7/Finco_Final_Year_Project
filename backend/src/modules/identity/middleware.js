import { AppError } from '../../shared/errors/AppError.js';
import { can } from './permissions.js';
import { sessionEnded } from './sessions.js';

/**
 * requireAuth: the request must carry a valid access token
 * (Authorization: Bearer ...) for a live session of an active user.
 * The user, with the role read from the database, is put on req.user.
 *
 * A user who must change a temporary password may only reach routes created
 * with { allowPasswordChangePending: true }.
 */
export function createAuthMiddleware(sessions) {
  function requireAuth({ allowPasswordChangePending = false } = {}) {
    return async (req, _res, next) => {
      try {
        const match = /^Bearer (\S+)$/.exec(req.get('authorization') ?? '');
        if (!match) throw sessionEnded();
        const user = await sessions.authenticate(match[1]);
        if (user.must_change_password && !allowPasswordChangePending) {
          throw new AppError(
            403,
            'PASSWORD_CHANGE_REQUIRED',
            'Please change your temporary password first',
          );
        }
        req.user = user;
        next();
      } catch (err) {
        next(err);
      }
    };
  }

  /** The signed-in user's role must hold `permission` (SRS 5.5 matrix). */
  function requirePermission(permission) {
    can('administrator', permission); // fails at start-up for an unknown permission name
    return (req, _res, next) => {
      if (!req.user) return next(sessionEnded());
      if (!can(req.user.role, permission)) {
        return next(new AppError(403, 'FORBIDDEN', 'You do not have permission to do this'));
      }
      next();
    };
  }

  return { requireAuth, requirePermission };
}
