import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createIdentity, hashPassword } from '../../src/modules/identity/index.js';
import { errorHandler } from '../../src/shared/http/errorHandler.js';
import { pool } from '../../src/shared/db/pool.js';
import { describeDb } from './helpers.js';

// TC-NFR-05 (NFR-05): bcrypt cost, server-side role checks (forbidden actions
// leave state unchanged), 15-minute idle logout with an active control
// session; plus the agreed 12-hour limit, token swapping and sign-in limits.
// The TLS step needs the deployed server and is reported as Partly tested.
//
// These tests go through the real HTTP API, so they commit rows to finco_test
// (users with unique emails, sessions, sign-in events, one audit entry).

// bcrypt at cost 12 takes about a quarter of a second per hash or comparison.
jest.setTimeout(30000);

const PASSWORD = 'correct horse battery';
const CSRF = { 'X-Requested-With': 'fincoerp' };
const ORIGIN = 'http://localhost:5173';
const MIN = 60 * 1000;

// A clock the tests can move forward, instead of waiting 15 minutes.
const clock = { now: new Date('2027-03-01T08:00:00.000Z') };
const advance = (minutes) => {
  clock.now = new Date(clock.now.getTime() + minutes * MIN);
};
const now = () => clock.now;

let app;

async function makeUser(role, { isActive = true, mustChange = false, password = PASSWORD } = {}) {
  const email = `${role}.${randomUUID()}@test.local`;
  const { rows } = await pool.query(
    `INSERT INTO users (email, full_name, password_hash, role, is_active, must_change_password)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [email, `Test ${role}`, await hashPassword(password), role, isActive, mustChange],
  );
  return { id: String(rows[0].id), email, password };
}

const refreshCookie = (res) =>
  /finco_rt=([^;]+)/.exec((res.headers['set-cookie'] ?? []).join(';'))?.[1];

async function signIn(user, target = app) {
  const res = await request(target)
    .post('/api/auth/login')
    .send({ email: user.email, password: user.password });
  expect(res.status).toBe(200);
  return { accessToken: res.body.accessToken, refresh: refreshCookie(res), res };
}

const me = (token, target = app) =>
  request(target).get('/api/auth/me').set('Authorization', `Bearer ${token}`);

const refresh = (cookie, headers = CSRF) =>
  request(app).post('/api/auth/refresh').set(headers).set('Cookie', `finco_rt=${cookie}`);

async function events(email) {
  const { rows } = await pool.query(
    'SELECT outcome FROM sign_in_events WHERE email = $1 ORDER BY id',
    [email],
  );
  return rows.map((r) => r.outcome);
}

describeDb('sign-in, sessions and role checks (TC-NFR-05)', () => {
  beforeAll(() => {
    app = createApp({ clock: now });
  });

  afterAll(async () => {
    await pool.end();
  });

  describe('sign-in', () => {
    it('stores passwords as bcrypt hashes with cost 12 or more', async () => {
      const user = await makeUser('bookkeeper');
      const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [user.id]);
      expect(bcrypt.getRounds(rows[0].password_hash)).toBeGreaterThanOrEqual(12);
    });

    it('signs in with email and password and sets a safe refresh cookie', async () => {
      const user = await makeUser('bookkeeper');
      const { res, refresh: cookie } = await signIn({ ...user, email: user.email.toUpperCase() });
      expect(res.body).toMatchObject({
        expiresIn: 900,
        user: { id: user.id, role: 'bookkeeper', mustChangePassword: false },
      });
      expect(typeof res.body.accessToken).toBe('string');
      expect(res.body.user.passwordHash).toBeUndefined();
      expect(cookie).toBeTruthy();
      const setCookie = res.headers['set-cookie'].join(';');
      expect(setCookie).toMatch(/HttpOnly/);
      expect(setCookie).toMatch(/Path=\/api\/auth/);
      expect(setCookie).toMatch(/SameSite=Lax/); // SameSite=None; Secure in production
      expect(await events(user.email)).toEqual(['success']);
    });

    it('gives the same general error for a wrong password and an unknown email', async () => {
      const user = await makeUser('claimant');
      const wrong = await request(app)
        .post('/api/auth/login')
        .send({ email: user.email, password: 'not the password' });
      const unknown = await request(app)
        .post('/api/auth/login')
        .send({ email: `nobody.${randomUUID()}@test.local`, password: PASSWORD });
      expect(wrong.status).toBe(401);
      expect(unknown.status).toBe(401);
      expect(wrong.body).toEqual(unknown.body);
      expect(wrong.body.error).toEqual({
        code: 'INVALID_LOGIN',
        message: 'Invalid email or password',
      });
      expect(await events(user.email)).toEqual(['failure']);
    });

    it('refuses an inactive user with the same general error', async () => {
      const user = await makeUser('claimant', { isActive: false });
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: user.email, password: PASSWORD });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_LOGIN');
    });

    it('blocks a sixth attempt after 5 failures in 15 minutes, even with the right password', async () => {
      const user = await makeUser('claimant');
      for (let i = 0; i < 5; i += 1) {
        const res = await request(app)
          .post('/api/auth/login')
          .send({ email: user.email, password: `wrong-${i}-password` });
        expect(res.status).toBe(401);
      }
      const blocked = await request(app)
        .post('/api/auth/login')
        .send({ email: user.email, password: PASSWORD });
      expect(blocked.status).toBe(429);
      expect(blocked.body.error.code).toBe('TOO_MANY_ATTEMPTS');
      expect((await events(user.email)).at(-1)).toBe('rate_limited');
    });
  });

  describe('server-side role checks', () => {
    // A probe app with two protected actions that change data when allowed.
    let probe;
    beforeAll(() => {
      const identity = createIdentity({
        jwtSecret: process.env.JWT_SECRET,
        clock: now,
        production: false,
        corsOrigin: ORIGIN,
      });
      probe = express();
      probe.use(express.json());
      probe.use('/api/auth', identity.authRouter);
      const addDepartment = async (req, res) => {
        await pool.query('INSERT INTO departments (name) VALUES ($1)', [req.body.name]);
        res.status(201).json({ created: req.body.name });
      };
      probe.post(
        '/probe/journal',
        identity.requireAuth(),
        identity.requirePermission('journals.manual'),
        addDepartment,
      );
      probe.post(
        '/probe/users',
        identity.requireAuth(),
        identity.requirePermission('users.manage'),
        addDepartment,
      );
      probe.use(errorHandler);
    });

    const departmentExists = async (name) =>
      (await pool.query('SELECT 1 FROM departments WHERE name = $1', [name])).rowCount === 1;

    it.each([
      ['verifier', '/probe/journal'],
      ['claimant', '/probe/journal'],
      ['administrator', '/probe/journal'],
      ['bookkeeper', '/probe/users'],
      ['general_manager', '/probe/users'],
    ])('refuses %s on %s and leaves the data unchanged', async (role, path) => {
      const user = await makeUser(role);
      const { accessToken } = await signIn(user, probe);
      const name = `Probe ${randomUUID()}`;
      const res = await request(probe)
        .post(path)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ name });
      expect(res.status).toBe(403);
      expect(res.body.error).toEqual({
        code: 'FORBIDDEN',
        message: 'You do not have permission to do this',
      });
      expect(await departmentExists(name)).toBe(false);
    });

    it.each([
      ['bookkeeper', '/probe/journal'],
      ['administrator', '/probe/users'],
    ])('allows %s on %s', async (role, path) => {
      const user = await makeUser(role);
      const { accessToken } = await signIn(user, probe);
      const name = `Probe ${randomUUID()}`;
      const res = await request(probe)
        .post(path)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ name });
      expect(res.status).toBe(201);
      expect(await departmentExists(name)).toBe(true);
    });

    it('refuses requests with no token, a malformed token or a forged token', async () => {
      expect((await request(probe).post('/probe/journal').send({})).status).toBe(401);
      expect((await me('not-a-token')).status).toBe(401);
      const user = await makeUser('bookkeeper');
      const { accessToken } = await signIn(user);
      const [h, p] = accessToken.split('.');
      expect((await me(`${h}.${p}.forged-signature`)).status).toBe(401);
    });

    it('reads the role from the database, not from the token', async () => {
      const user = await makeUser('bookkeeper');
      const { accessToken } = await signIn(user);
      const ok = await me(accessToken);
      expect(ok.body.user.role).toBe('bookkeeper');
      expect(ok.body.permissions).toContain('journals.manual');
      expect(ok.body.permissions).not.toContain('users.manage');
    });
  });

  describe('session limits', () => {
    it('ends a session idle for 15 minutes while an active control session stays usable', async () => {
      const idleUser = await makeUser('claimant');
      const activeUser = await makeUser('claimant');
      const idle = await signIn(idleUser);
      let active = await signIn(activeUser);

      advance(10);
      // The active session keeps working (the frontend refreshes before expiry).
      const swapped = await refresh(active.refresh);
      expect(swapped.status).toBe(200);
      active = { accessToken: swapped.body.accessToken, refresh: refreshCookie(swapped) };
      expect((await me(active.accessToken)).status).toBe(200);

      advance(6); // idle session: 16 minutes since its last use
      expect((await me(idle.accessToken)).status).toBe(401);
      expect((await refresh(idle.refresh)).status).toBe(401);
      expect((await me(active.accessToken)).status).toBe(200);
    });

    it('ends every session 12 hours after sign-in, even when active', async () => {
      const user = await makeUser('claimant');
      let session = await signIn(user);
      for (let minutes = 10; minutes <= 710; minutes += 10) {
        advance(10);
        const res = await refresh(session.refresh);
        expect(res.status).toBe(200);
        session = { accessToken: res.body.accessToken, refresh: refreshCookie(res) };
      }
      advance(9); // 11 h 59 min: still allowed
      expect((await me(session.accessToken)).status).toBe(200);
      advance(2); // 12 h 01 min
      expect((await me(session.accessToken)).status).toBe(401);
      expect((await refresh(session.refresh)).status).toBe(401);
    });

    it('signs a user out at once when deactivated or when the role changes', async () => {
      const deactivated = await makeUser('bookkeeper');
      const promoted = await makeUser('claimant');
      const a = await signIn(deactivated);
      const b = await signIn(promoted);

      await pool.query('UPDATE users SET is_active = false WHERE id = $1', [deactivated.id]);
      await pool.query(`UPDATE users SET role = 'bookkeeper' WHERE id = $1`, [promoted.id]);

      expect((await me(a.accessToken)).status).toBe(401);
      expect((await refresh(a.refresh)).status).toBe(401);
      expect((await me(b.accessToken)).status).toBe(401);
      expect((await refresh(b.refresh)).status).toBe(401);
    });
  });

  describe('refresh tokens', () => {
    it('swaps the token on each refresh; reusing an old one ends the whole session', async () => {
      const user = await makeUser('claimant');
      const first = await signIn(user);
      const second = await refresh(first.refresh);
      expect(second.status).toBe(200);
      const secondCookie = refreshCookie(second);
      expect(secondCookie).not.toBe(first.refresh);

      expect((await refresh(first.refresh)).status).toBe(401); // copied token used again
      expect((await refresh(secondCookie)).status).toBe(401); // whole family now revoked
      expect((await me(second.body.accessToken)).status).toBe(401);
    });

    it('needs the custom header and a matching origin', async () => {
      const user = await makeUser('claimant');
      const { refresh: cookie } = await signIn(user);
      expect((await refresh(cookie, {})).status).toBe(403);
      expect((await refresh(cookie, { ...CSRF, Origin: 'https://evil.example' })).status).toBe(403);
      expect((await refresh(cookie, { ...CSRF, Origin: ORIGIN })).status).toBe(200);
    });

    it('logs out: the session and its refresh token stop working', async () => {
      const user = await makeUser('claimant');
      const session = await signIn(user);
      const res = await request(app)
        .post('/api/auth/logout')
        .set(CSRF)
        .set('Authorization', `Bearer ${session.accessToken}`);
      expect(res.status).toBe(204);
      expect(res.headers['set-cookie'].join(';')).toMatch(/finco_rt=;/);
      expect((await me(session.accessToken)).status).toBe(401);
      expect((await refresh(session.refresh)).status).toBe(401);
    });
  });

  describe('temporary passwords', () => {
    it('makes the user change a temporary password before doing anything else', async () => {
      const user = await makeUser('bookkeeper', { mustChange: true });
      const first = await signIn(user);
      expect(first.res.body.user.mustChangePassword).toBe(true);

      const blocked = await request(app)
        .post('/api/auth/logout')
        .set(CSRF)
        .set('Authorization', `Bearer ${first.accessToken}`);
      expect(blocked.status).toBe(204); // logging out is always allowed

      const again = await signIn(user);
      const change = (body) =>
        request(app)
          .post('/api/auth/change-password')
          .set('Authorization', `Bearer ${again.accessToken}`)
          .send(body);

      expect(
        (await change({ currentPassword: PASSWORD, newPassword: 'short' })).body.error.code,
      ).toBe('WEAK_PASSWORD');
      expect(
        (await change({ currentPassword: 'wrong password!', newPassword: 'a brand new password' }))
          .body.error.code,
      ).toBe('WRONG_PASSWORD');

      const ok = await change({ currentPassword: PASSWORD, newPassword: 'a brand new password' });
      expect(ok.status).toBe(200);
      expect(ok.body.user.mustChangePassword).toBe(false);
      expect((await me(again.accessToken)).status).toBe(401); // old session ended
      expect((await me(ok.body.accessToken)).status).toBe(200);
      await signIn({ ...user, password: 'a brand new password' });

      // Audited, with no password data in the entry.
      const { rows } = await pool.query(
        `SELECT old_values, new_values FROM audit_log_entries
         WHERE action = 'user.password_changed' AND record_id = $1`,
        [user.id],
      );
      expect(rows).toEqual([{ old_values: null, new_values: null }]);
    });

    it('blocks protected actions until the temporary password is changed', async () => {
      const identity = createIdentity({
        jwtSecret: process.env.JWT_SECRET,
        clock: now,
        production: false,
        corsOrigin: ORIGIN,
      });
      const probe = express();
      probe.use(express.json());
      probe.use('/api/auth', identity.authRouter);
      probe.get('/probe', identity.requireAuth(), (req, res) => res.json({ ok: true }));
      probe.use(errorHandler);

      const user = await makeUser('bookkeeper', { mustChange: true });
      const { accessToken } = await signIn(user, probe);
      const res = await request(probe).get('/probe').set('Authorization', `Bearer ${accessToken}`);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
      expect((await me(accessToken, probe)).status).toBe(200);
    });
  });
});
