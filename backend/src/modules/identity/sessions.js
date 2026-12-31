import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import { AppError } from '../../shared/errors/AppError.js';

export const staffRoles = [
  'administrator',
  'bookkeeper',
  'claimant',
  'line_manager',
  'general_manager',
  'chief_executive',
  'verifier',
];

const cost = 12;
const digest = (token) => createHash('sha256').update(token).digest('hex');
const validPassword = (value) =>
  typeof value === 'string' && value.length > 0 && Buffer.byteLength(value) <= 72;

export function hashPassword(password) {
  if (!validPassword(password)) {
    throw new AppError(400, 'INVALID_PASSWORD', 'Password must contain 1 to 72 bytes');
  }
  return bcrypt.hash(password, cost);
}

const invalidLogin = () => new AppError(401, 'INVALID_LOGIN', 'Invalid email or password');
const expired = () => new AppError(401, 'UNAUTHENTICATED', 'Please sign in');
let dummyHash;

export async function login(database, transaction, body) {
  const email = typeof body?.email === 'string' ? body.email.trim() : '';
  if (!email || email.length > 254 || email.includes('\0') || !validPassword(body.password)) {
    throw invalidLogin();
  }

  // Do comparable bcrypt work for unknown accounts and unusable stored hashes.
  dummyHash ??= hashPassword(randomBytes(32).toString('hex'));
  const fallback = await dummyHash;
  // Pool.query releases its connection before the expensive comparison.
  const { rows } = await database.query(
    'SELECT id, password_hash, is_active, token_version FROM users WHERE lower(email) = lower($1)',
    [email],
  );
  const user = rows[0];
  const usable =
    user?.is_active &&
    /^\$2[ab]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(user.password_hash) &&
    bcrypt.getRounds(user.password_hash) >= cost;
  const match = await bcrypt.compare(body.password, usable ? user.password_hash : fallback);
  if (!usable || !match) throw invalidLogin();

  return transaction((db) => issueSession(db, user, email));
}

async function issueSession(db, user, email) {
  // Recheck identity and version after comparison. Migration 012 increments
  // the version on password, role and activation changes.
  const updated = await db.query(
    `UPDATE users SET last_login_at = clock_timestamp()
     WHERE id = $1 AND is_active AND token_version = $2 AND lower(email) = lower($3)
     RETURNING id, role`,
    [user.id, user.token_version, email],
  );
  if (!updated.rowCount) throw invalidLogin();

  const token = randomBytes(32).toString('base64url');
  await db.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, token_version, last_used_at, expires_at)
     VALUES ($1, $2, $3, clock_timestamp(), clock_timestamp() + interval '15 minutes')`,
    [user.id, digest(token), user.token_version],
  );
  return { token, user: updated.rows[0] };
}

// The session, role check and protected action share a transaction. A failed
// action cannot extend idle time or leave a partial business change behind.
export function protectedAction(transaction, roles, action, interactive = false) {
  if (!Array.isArray(roles) || !roles.length || !roles.every((role) => staffRoles.includes(role))) {
    throw new Error('Every protected action needs an explicit list of valid roles');
  }
  return async (req, res) => {
    const token = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(req.get('authorization'))?.[1];
    if (!token) throw expired();

    const result = await transaction(async (db) => {
      const { rows } = await db.query(
        `SELECT u.id, u.role, t.id AS session_id
         FROM refresh_tokens t JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = $1 AND u.is_active AND t.token_version = u.token_version
           AND t.revoked_at IS NULL AND t.expires_at > clock_timestamp()
           AND t.last_used_at > clock_timestamp() - interval '15 minutes'
         FOR UPDATE OF t FOR SHARE OF u`,
        [digest(token)],
      );
      const actor = rows[0];
      if (!actor) throw expired();
      if (!roles.includes(actor.role)) {
        throw new AppError(403, 'FORBIDDEN', 'Action not permitted');
      }
      if (interactive) {
        await db.query(
          `UPDATE refresh_tokens SET last_used_at = clock_timestamp(),
             expires_at = clock_timestamp() + interval '15 minutes' WHERE id = $1`,
          [actor.session_id],
        );
      }
      return action(db, actor, req);
    });
    res.json(result);
  };
}

export async function logout(db, actor) {
  await db.query('UPDATE refresh_tokens SET revoked_at = clock_timestamp() WHERE id = $1', [
    actor.session_id,
  ]);
  return { signedOut: true };
}
