import { createHash, randomBytes } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';

// Session lengths (NFR-05 and the agreed design).
export const ACCESS_TOKEN_SECONDS = 15 * 60;
export const IDLE_LIMIT_MS = 15 * 60 * 1000;
export const ABSOLUTE_LIMIT_MS = 12 * 60 * 60 * 1000;

const ISSUER = 'fincoerp-api';

/**
 * Short-lived access token. It names the user (sub), the session (sid) and
 * the user's token_version (ver). It is only a pointer: every request still
 * checks the session and the user in the database.
 */
export async function signAccessToken(secretKey, { userId, sessionId, tokenVersion }, now) {
  const issuedAt = Math.floor(now.getTime() / 1000);
  return new SignJWT({ sid: sessionId, ver: tokenVersion })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ISSUER)
    .setSubject(String(userId))
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + ACCESS_TOKEN_SECONDS)
    .sign(secretKey);
}

/** Returns the token's claims, or null if it is invalid or expired. */
export async function verifyAccessToken(secretKey, token, now) {
  try {
    const { payload } = await jwtVerify(token, secretKey, {
      issuer: ISSUER,
      algorithms: ['HS256'],
      currentDate: now,
    });
    if (typeof payload.sid !== 'string' || typeof payload.ver !== 'number') return null;
    return payload;
  } catch {
    return null;
  }
}

/** A random refresh token, and the SHA-256 digest that is stored instead of it. */
export function newRefreshToken() {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashRefreshToken(token) };
}

export function hashRefreshToken(token) {
  return createHash('sha256').update(token).digest('hex');
}
