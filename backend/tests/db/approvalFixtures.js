import { createHash, randomBytes } from 'node:crypto';
import request from 'supertest';
import { routeClaim } from '../../src/modules/approvals/index.js';
import { addClaim, addJournal } from './helpers.js';

// Issue test sessions directly so these tests exercise real permissions without
// paying the cost of bcrypt on every approval.
export async function issueToken(db, userId) {
  const token = randomBytes(32).toString('base64url');
  await db.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, token_version, last_used_at, expires_at)
     SELECT id, $2, token_version, now(), now() + interval '15 minutes' FROM users WHERE id = $1`,
    [userId, createHash('sha256').update(token).digest('hex')],
  );
  return token;
}

export async function approve(db, app, path, userId, body = {}) {
  const token = await issueToken(db, userId);
  return request(app).post(path).auth(token, { type: 'bearer' }).send(body);
}

export async function snapshot(db) {
  const steps = await db.query('SELECT * FROM approval_steps ORDER BY id');
  const journals = await db.query('SELECT * FROM journal_entries ORDER BY id');
  const lines = await db.query('SELECT * FROM journal_lines ORDER BY id');
  const claims = await db.query('SELECT * FROM expense_claims ORDER BY id');
  const bills = await db.query('SELECT * FROM supplier_bills ORDER BY id');
  const numbers = await db.query(
    "SELECT next_value FROM number_sequences WHERE name = 'journal_entry'",
  );
  return {
    steps: steps.rows,
    journals: journals.rows,
    lines: lines.rows,
    claims: claims.rows,
    bills: bills.rows,
    numbers: numbers.rows,
  };
}

export async function routedClaim(db, base, { aboveB = false } = {}) {
  const { claimant, line_manager: manager } = base.users;
  await db.query('UPDATE users SET line_manager_id = $1 WHERE id = $2', [manager, claimant]);
  const id = await addClaim(db, base, claimant);
  await db.query(
    `INSERT INTO settings (key, value)
     VALUES ('approval_threshold_a_kobo', '1000000'), ('approval_threshold_b_kobo', $1)`,
    [aboveB ? '1100000' : '2000000'],
  );
  const route = await routeClaim(db, id, { screening: 'clear', overBudget: false });
  expect(route.levels).toEqual(aboveB ? [1, 2, 3] : [1, 2]);
  return `/api/claims/${id}/approve`;
}

export function postFixture(db, base, { source, id }, { credit = 1200000, status } = {}) {
  return addJournal(
    db,
    base,
    [
      [base.accounts.fuel, 1200000, 0],
      [base.accounts.reimbursementPayable, 0, credit],
    ],
    {
      sourceType: source,
      sourceId: id,
      status,
    },
  );
}
