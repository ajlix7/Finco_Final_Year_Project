import bcrypt from 'bcrypt';
import { AppError } from '../../shared/errors/AppError.js';

// NFR-05: bcrypt with a cost factor of at least 12.
export const BCRYPT_COST = 12;

// At least 10 characters (agreed); at most 72 bytes, because bcrypt ignores
// anything beyond that. No forced mix of symbols and numbers (NIST guidance).
export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_BYTES = 72;

const BCRYPT_FORMAT = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

/** Throws a 400 error if the password breaks the rules above. */
export function checkNewPassword(password) {
  if (typeof password !== 'string' || [...password].length < MIN_PASSWORD_LENGTH) {
    throw new AppError(
      400,
      'WEAK_PASSWORD',
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters long`,
    );
  }
  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    throw new AppError(400, 'WEAK_PASSWORD', 'Password is too long (72 bytes at most)');
  }
}

export async function hashPassword(password) {
  checkNewPassword(password);
  return bcrypt.hash(password, BCRYPT_COST);
}

// A hash of a random value, compared against when the email is unknown, so
// the response time does not reveal which emails have accounts.
let dummyHash;
function getDummyHash() {
  dummyHash ??= bcrypt.hash(`dummy-${Math.random()}`, BCRYPT_COST);
  return dummyHash;
}

/**
 * Compares a password with a stored hash. Unknown users, malformed hashes and
 * hashes below the required cost all fail, after the same amount of work.
 */
export async function verifyPassword(password, storedHash) {
  const candidate =
    typeof password === 'string' && Buffer.byteLength(password, 'utf8') <= MAX_PASSWORD_BYTES
      ? password
      : '';
  const usable =
    typeof storedHash === 'string' &&
    BCRYPT_FORMAT.test(storedHash) &&
    bcrypt.getRounds(storedHash) >= BCRYPT_COST;
  const match = await bcrypt.compare(candidate, usable ? storedHash : await getDummyHash());
  return usable && match && candidate !== '';
}
