import bcrypt from 'bcrypt';
import {
  BCRYPT_COST,
  checkNewPassword,
  hashPassword,
  verifyPassword,
} from '../../src/modules/identity/passwords.js';

// TC-NFR-05 (NFR-05), password part: bcrypt cost of at least 12 and the
// agreed length rules (10 characters to 72 bytes).

describe('password hashing', () => {
  it('uses bcrypt with a cost of at least 12', async () => {
    expect(BCRYPT_COST).toBeGreaterThanOrEqual(12);
    const hash = await hashPassword('a long enough password');
    expect(bcrypt.getRounds(hash)).toBeGreaterThanOrEqual(12);
  });

  it('verifies the right password and refuses a wrong one', async () => {
    const hash = await hashPassword('correct horse battery');
    expect(await verifyPassword('correct horse battery', hash)).toBe(true);
    expect(await verifyPassword('correct horse batterz', hash)).toBe(false);
  });

  it('refuses hashes below cost 12 and malformed hashes', async () => {
    const weak = await bcrypt.hash('correct horse battery', 4);
    expect(await verifyPassword('correct horse battery', weak)).toBe(false);
    expect(await verifyPassword('anything', 'not-a-real-hash')).toBe(false);
    expect(await verifyPassword('anything', undefined)).toBe(false);
  });
});

describe('password rules', () => {
  it('needs at least 10 characters', () => {
    expect(() => checkNewPassword('123456789')).toThrow(/at least 10/);
    expect(() => checkNewPassword('1234567890')).not.toThrow();
  });

  it('allows up to 72 bytes and refuses more', () => {
    expect(() => checkNewPassword('a'.repeat(72))).not.toThrow();
    expect(() => checkNewPassword('a'.repeat(73))).toThrow(/72 bytes/);
  });

  it('counts characters for the minimum and bytes for the maximum', () => {
    expect(() => checkNewPassword('ñ'.repeat(10))).not.toThrow(); // 10 characters, 20 bytes
    expect(() => checkNewPassword('ñ'.repeat(37))).toThrow(/72 bytes/); // 74 bytes
  });

  it('refuses non-text input', () => {
    expect(() => checkNewPassword(undefined)).toThrow();
    expect(() => checkNewPassword(12345678901)).toThrow();
  });
});
