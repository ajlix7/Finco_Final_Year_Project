import { AppError } from '../../shared/errors/AppError.js';
import { pool, withTransaction } from '../../shared/db/pool.js';
import { record } from '../audit/index.js';
import { checkNewPassword, hashPassword, verifyPassword } from './passwords.js';
import {
  ABSOLUTE_LIMIT_MS,
  IDLE_LIMIT_MS,
  hashRefreshToken,
  newRefreshToken,
  signAccessToken,
  verifyAccessToken,
} from './tokens.js';
import { logSignIn } from './signInLog.js';

// One generic message for every failed sign-in: it never says which field was wrong.
const invalidLogin = () => new AppError(401, 'INVALID_LOGIN', 'Invalid email or password');
export const sessionEnded = () => new AppError(401, 'UNAUTHENTICATED', 'Please sign in again');

// Write last_used_at at most this often, to avoid a database write on every request.
const TOUCH_AFTER_MS = 30 * 1000;

const USER_FIELDS = `u.id, u.email, u.full_name, u.role, u.is_active, u.token_version,
  u.must_change_password, u.password_hash`;

export function publicUser(row) {
  return {
    id: String(row.id),
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    mustChangePassword: row.must_change_password,
  };
}

/** True if the session row (joined with its user) may still be used at `now`. */
function sessionUsable(row, now, tokenVersion = row.token_version) {
  return (
    row.is_active &&
    row.revoked_at === null &&
    row.replaced_by_id === null &&
    row.session_token_version === row.token_version &&
    tokenVersion === row.token_version &&
    now - row.last_used_at <= IDLE_LIMIT_MS &&
    now - row.session_started_at <= ABSOLUTE_LIMIT_MS
  );
}

export function createSessionService({ secretKey, clock }) {
  async function issue(db, user, now, family) {
    const refresh = newRefreshToken();
    const startedAt = family?.startedAt ?? now;
    const { rows } = await db.query(
      `INSERT INTO refresh_tokens
         (user_id, token_hash, issued_at, last_used_at, expires_at,
          session_started_at, token_version, family_id)
       VALUES ($1, $2, $3, $3, $4, $5, $6, coalesce($7::uuid, gen_random_uuid()))
       RETURNING id, family_id`,
      [
        user.id,
        refresh.hash,
        now,
        new Date(startedAt.getTime() + ABSOLUTE_LIMIT_MS),
        startedAt,
        user.token_version,
        family?.id ?? null,
      ],
    );
    const session = rows[0];
    const accessToken = await signAccessToken(
      secretKey,
      { userId: user.id, sessionId: session.family_id, tokenVersion: user.token_version },
      now,
    );
    return { accessToken, refreshToken: refresh.token, tokenId: session.id, user };
  }

  return {
    /** Email + password sign-in (NFR-05). Logs every attempt separately. */
    async login({ email, password, ip, userAgent }) {
      const now = clock();
      const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase().slice(0, 254) : '';
      const { rows } = await pool.query(
        `SELECT ${USER_FIELDS} FROM users u WHERE lower(u.email) = $1`,
        [cleanEmail],
      );
      const user = rows[0];
      const passwordOk = await verifyPassword(password, user?.password_hash);
      if (!user || !user.is_active || !passwordOk) {
        await logSignIn({ email: cleanEmail, userId: user?.id, ip, userAgent, outcome: 'failure' });
        throw invalidLogin();
      }
      const result = await withTransaction(async (db) => {
        await db.query('UPDATE users SET last_login_at = $2 WHERE id = $1', [user.id, now]);
        return issue(db, user, now);
      });
      await logSignIn({ email: cleanEmail, userId: user.id, ip, userAgent, outcome: 'success' });
      return result;
    },

    /**
     * Checks an access token and its session on every request. Returns the
     * user, or throws 401. Also records the activity for the idle limit.
     */
    async authenticate(accessToken) {
      const now = clock();
      const claims = await verifyAccessToken(secretKey, accessToken, now);
      if (!claims) throw sessionEnded();
      const { rows } = await pool.query(
        `SELECT ${USER_FIELDS}, s.id AS token_id, s.revoked_at, s.replaced_by_id,
                s.last_used_at, s.session_started_at, s.token_version AS session_token_version
         FROM refresh_tokens s JOIN users u ON u.id = s.user_id
         WHERE s.family_id = $1 AND u.id = $2 AND s.replaced_by_id IS NULL`,
        [claims.sid, claims.sub],
      );
      const row = rows[0];
      if (!row || !sessionUsable(row, now, claims.ver)) throw sessionEnded();
      if (now - row.last_used_at > TOUCH_AFTER_MS) {
        await pool.query('UPDATE refresh_tokens SET last_used_at = $2 WHERE id = $1', [
          row.token_id,
          now,
        ]);
      }
      return { ...row, sessionId: claims.sid };
    },

    /**
     * Swaps a refresh token for a new one in the same session. Using an
     * already-swapped token again means it was copied: the whole session ends.
     */
    async refresh(refreshToken) {
      if (typeof refreshToken !== 'string' || !refreshToken) throw sessionEnded();
      const now = clock();
      return withTransaction(async (db) => {
        const { rows } = await db.query(
          `SELECT ${USER_FIELDS}, s.id AS token_id, s.family_id, s.revoked_at, s.replaced_by_id,
                  s.last_used_at, s.session_started_at, s.token_version AS session_token_version
           FROM refresh_tokens s JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = $1
           FOR UPDATE OF s`,
          [hashRefreshToken(refreshToken)],
        );
        const row = rows[0];
        if (!row) throw sessionEnded();
        if (row.revoked_at !== null || row.replaced_by_id !== null) {
          await revokeFamily(db, row.family_id, now);
          return { reused: true };
        }
        if (!sessionUsable(row, now)) throw sessionEnded();
        const next = await issue(db, row, now, {
          id: row.family_id,
          startedAt: row.session_started_at,
        });
        await db.query(
          'UPDATE refresh_tokens SET revoked_at = $2, replaced_by_id = $3 WHERE id = $1',
          [row.token_id, now, next.tokenId],
        );
        return next;
      }).then((result) => {
        // Throw after COMMIT, so the family revocation above is kept.
        if (result.reused) throw sessionEnded();
        return result;
      });
    },

    /** Ends the whole session (every token in its family). */
    async logout(sessionId) {
      await revokeFamily(pool, sessionId, clock());
    },

    /**
     * Changes the signed-in user's password. The database trigger ends every
     * existing session; the user gets a fresh one. Audited without any values.
     */
    async changePassword(user, { currentPassword, newPassword }) {
      checkNewPassword(newPassword);
      const ok = await verifyPassword(currentPassword, user.password_hash);
      if (!ok) throw new AppError(400, 'WRONG_PASSWORD', 'Current password is not correct');
      if (await verifyPassword(newPassword, user.password_hash)) {
        throw new AppError(400, 'WEAK_PASSWORD', 'New password must differ from the current one');
      }
      const newHash = await hashPassword(newPassword);
      const now = clock();
      return withTransaction(async (db) => {
        const { rows } = await db.query(
          `UPDATE users SET password_hash = $2, must_change_password = false
           WHERE id = $1 AND is_active
           RETURNING id, email, full_name, role, is_active, token_version, must_change_password`,
          [user.id, newHash],
        );
        if (!rows[0]) throw sessionEnded();
        await revokeFamily(db, user.sessionId, now);
        await record(db, {
          actorId: user.id,
          action: 'user.password_changed',
          recordType: 'users',
          recordId: user.id,
          occurredAt: now,
        });
        return issue(db, rows[0], now);
      });
    },
  };
}

async function revokeFamily(db, familyId, now) {
  await db.query(
    'UPDATE refresh_tokens SET revoked_at = $2 WHERE family_id = $1 AND revoked_at IS NULL',
    [familyId, now],
  );
}
