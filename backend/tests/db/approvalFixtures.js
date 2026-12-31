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

// Existing, explicitly assigned steps only. The bill submission policy is OPEN-02.
export async function assignedBill(
  db,
  base,
  { manager = base.users.line_manager, gm = null } = {},
) {
  const { rows } = await db.query(
    `WITH supplier AS (INSERT INTO suppliers (name) VALUES ('Sample') RETURNING id)
     INSERT INTO supplier_bills
       (ref_no, supplier_id, bill_date, due_date, subtotal_kobo, total_kobo, created_by, current_level)
     SELECT next_number('supplier_bill'), id, CURRENT_DATE, CURRENT_DATE, 1200000, 1200000, $1, 1
     FROM supplier RETURNING id`,
    [base.users.bookkeeper],
  );
  const id = rows[0].id;
  await db.query(
    `INSERT INTO supplier_bill_lines
       (bill_id, line_no, description, expense_account_id, net_kobo, vat_rate_bp, vat_kobo)
     VALUES ($1, 1, 'Fuel', $2, 1200000, 0, 0)`,
    [id, base.accounts.fuel],
  );
  await db.query(
    `INSERT INTO approval_steps (bill_id, level, required_role, approver_id)
     VALUES ($1, 1, 'line_manager', $2), ($1, 2, 'general_manager', $3)`,
    [id, manager, gm],
  );
  return `/api/bills/${id}/approve`;
}

export function postFixture(db, base, { source, id }, { credit = 1200000, status } = {}) {
  const payable =
    source === 'supplier_bill' ? base.accounts.payables : base.accounts.reimbursementPayable;
  return addJournal(
    db,
    base,
    [
      [base.accounts.fuel, 1200000, 0],
      [payable, 0, credit],
    ],
    {
      sourceType: source,
      sourceId: id,
      status,
    },
  );
}
