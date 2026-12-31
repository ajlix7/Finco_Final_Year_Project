import bcrypt from 'bcrypt';
import request from 'supertest';
import { hashPassword, login } from '../../src/modules/identity/index.js';
import { addUser, describeDb, withRollback } from './helpers.js';
import { testApp } from './api.js';

const credentials = { email: 'verifier@example.test', password: 'test-only password' };
const signIn = (app, body = credentials) => request(app).post('/api/auth/login').send(body);
const session = (app, token) =>
  request(app).get('/api/auth/session').auth(token, { type: 'bearer' });

describeDb('TC-NFR-05 login and direct requests', () => {
  let hash;
  beforeAll(async () => {
    hash = await hashPassword(credentials.password);
  });

  async function setup(db) {
    const id = await addUser(db, 'verifier');
    await db.query('UPDATE users SET email = $1, password_hash = $2 WHERE id = $3', [
      credentials.email,
      hash,
      id,
    ]);
    return { app: testApp(db), id };
  }

  it('uses cost 12+ and hides whether the account exists or is inactive', async () => {
    expect(bcrypt.getRounds(hash)).toBeGreaterThanOrEqual(12);
    await withRollback(async (db) => {
      const { app, id } = await setup(db);
      const wrong = await signIn(app, { ...credentials, password: 'wrong' }).expect(401);
      const other = { ...credentials, email: 'other@example.test' };
      const unknown = await signIn(app, other).expect(401);
      await db.query('UPDATE users SET is_active = false WHERE id = $1', [id]);
      const inactive = await signIn(app).expect(401);
      expect(wrong.body).toEqual(unknown.body);
      expect(inactive.body).toEqual(wrong.body);
      const sessions = await db.query('SELECT id FROM refresh_tokens WHERE user_id = $1', [id]);
      expect(sessions.rows).toEqual([]);
    });
  });

  it('does not renew idle time on session polling and revokes the token on logout', async () => {
    await withRollback(async (db) => {
      const { app, id } = await setup(db);
      const idle = (await signIn(app).expect(200)).body.token;
      await db.query(
        `UPDATE refresh_tokens SET last_used_at = clock_timestamp() - interval '15 minutes'
         WHERE user_id = $1`,
        [id],
      );
      const active = (await signIn(app).expect(200)).body.token;
      await db.query(
        `UPDATE refresh_tokens SET last_used_at = clock_timestamp() - interval '14 minutes'
         WHERE user_id = $1 AND last_used_at > clock_timestamp() - interval '1 minute'`,
        [id],
      );
      await session(app, idle).expect(401);
      await session(app, active).expect(200, { id, role: 'verifier' });
      await session(app, active).expect(200);
      const recent = await db.query(
        `SELECT token_hash FROM refresh_tokens
         WHERE user_id = $1 AND last_used_at > clock_timestamp() - interval '1 minute'`,
        [id],
      );
      expect(recent.rowCount).toBe(0);
      const stored = await db.query('SELECT token_hash FROM refresh_tokens WHERE user_id = $1', [
        id,
      ]);
      expect(stored.rows).toHaveLength(2);
      for (const row of stored.rows) expect(row.token_hash).toMatch(/^[a-f0-9]{64}$/);
      await request(app).post('/api/auth/logout').auth(active, { type: 'bearer' }).expect(200);
      await session(app, active).expect(401);
    });
  });

  it('verifies credentials before starting a write and rechecks the user version', async () => {
    await withRollback(async (db) => {
      const { id } = await setup(db);
      let writes = 0;
      const transaction = async (work) => {
        writes++;
        await db.query("UPDATE users SET role = 'claimant' WHERE id = $1", [id]);
        return work(db);
      };
      const wrong = { ...credentials, password: 'incorrect' };
      await expect(login(db, transaction, wrong)).rejects.toMatchObject({ status: 401 });
      expect(writes).toBe(0);
      await expect(login(db, transaction, credentials)).rejects.toMatchObject({ status: 401 });
      expect(writes).toBe(1);
      const tokens = await db.query('SELECT id FROM refresh_tokens WHERE user_id = $1', [id]);
      expect(tokens.rowCount).toBe(0);
    });
  });

  it('revokes existing sessions on password changes and deactivation', async () => {
    await withRollback(async (db) => {
      const { app, id } = await setup(db);
      const first = (await signIn(app).expect(200)).body.token;
      await db.query("UPDATE users SET password_hash = 'disabled' WHERE id = $1", [id]);
      await session(app, first).expect(401);
      await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, id]);
      await session(app, first).expect(401);
      const second = (await signIn(app).expect(200)).body.token;
      await db.query('UPDATE users SET is_active = false WHERE id = $1', [id]);
      await session(app, second).expect(401);
      await db.query('UPDATE users SET is_active = true WHERE id = $1', [id]);
      await session(app, second).expect(401);
    });
  });

  it('rejects missing credentials, forged roles and sessions from an earlier role', async () => {
    await withRollback(async (db) => {
      const { app, id } = await setup(db);
      const { token } = (await signIn(app).expect(200)).body;
      for (const path of ['/api/claims/1/approve', '/api/bills/1/approve']) {
        await request(app).post(path).expect(401);
        await request(app)
          .post(path)
          .auth(token, { type: 'bearer' })
          .send({ role: 'line_manager' })
          .expect(403);
      }
      await db.query("UPDATE users SET role = 'line_manager' WHERE id = $1", [id]);
      await session(app, token).expect(401);
      await db.query("UPDATE users SET role = 'verifier' WHERE id = $1", [id]);
      await session(app, token).expect(401);
    });
  });
});
