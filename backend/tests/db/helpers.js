import pg from 'pg';

// Database tests run against finco_test. They connect as finco_app, the same
// restricted user the API uses, so they also prove its access rights.
// Without TEST_DATABASE_URL they are skipped (see .env.example).
const APP_URL = process.env.TEST_DATABASE_URL;
const OWNER_URL = process.env.TEST_MIGRATION_DATABASE_URL;

export const describeDb = APP_URL ? describe : describe.skip;
export const hasOwnerUrl = Boolean(OWNER_URL);

if (!APP_URL) {
  console.warn('TEST_DATABASE_URL is not set: database tests are skipped.');
}

/**
 * Runs `work` in a transaction that is always rolled back,
 * so tests never leave data behind.
 */
export async function withRollback(work, { asOwner = false } = {}) {
  const client = new pg.Client({ connectionString: asOwner ? OWNER_URL : APP_URL });
  await client.connect();
  try {
    await client.query('BEGIN');
    return await work(client);
  } finally {
    await client.query('ROLLBACK').catch(() => {});
    await client.end();
  }
}

/** Fires the checks that normally run at COMMIT (deferred constraint triggers). */
export async function checkNow(client) {
  await client.query('SET CONSTRAINTS ALL IMMEDIATE');
  await client.query('SET CONSTRAINTS ALL DEFERRED');
}

/**
 * Expects `fn` to fail with an error matching `pattern`. Uses a savepoint, so
 * the surrounding transaction can carry on after the expected error.
 */
export async function expectDbError(client, fn, pattern) {
  await client.query('SAVEPOINT expect_error');
  let error;
  try {
    await fn();
  } catch (err) {
    error = err;
  }
  if (error) {
    await client.query('ROLLBACK TO SAVEPOINT expect_error');
    expect(error.message).toMatch(pattern);
  } else {
    await client.query('RELEASE SAVEPOINT expect_error');
    throw new Error(`Expected a database error matching ${pattern}, but the statement succeeded`);
  }
}

async function one(client, sql, params) {
  const { rows } = await client.query(sql, params);
  return rows[0];
}

/** Inserts a user and returns its id. */
export async function addUser(client, role, extra = {}) {
  const n = Math.random().toString(36).slice(2, 10);
  const row = await one(
    client,
    `INSERT INTO users (email, full_name, password_hash, role, department_id, is_active)
     VALUES ($1, $2, 'not-a-real-hash', $3, $4, $5) RETURNING id`,
    [
      `${role}.${n}@test.local`,
      `Test ${role}`,
      role,
      extra.departmentId ?? null,
      extra.isActive ?? true,
    ],
  );
  return row.id;
}

/**
 * Minimum data most tests need: a department, one user per role, an open
 * February 2027 period, the accounts the posting rules use, and a category.
 */
export async function seedBase(client) {
  const dept = await one(
    client,
    `INSERT INTO departments (name) VALUES ('Operations') RETURNING id`,
  );
  const departmentId = dept.id;
  const users = {};
  for (const role of [
    'claimant',
    'line_manager',
    'general_manager',
    'chief_executive',
    'bookkeeper',
  ]) {
    users[role] = await addUser(client, role, { departmentId });
  }
  const period = await one(
    client,
    `INSERT INTO accounting_periods (name, start_date, end_date)
     VALUES ('2027-02', '2027-02-01', '2027-02-28') RETURNING id`,
  );
  const account = async (code, name, type, opts = {}) =>
    (
      await one(
        client,
        `INSERT INTO accounts (code, name, type, is_bank, system_key)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [code, name, type, opts.isBank ?? false, opts.systemKey ?? null],
      )
    ).id;
  const accounts = {
    bank: await account('1010', 'Bank', 'asset', { isBank: true }),
    payables: await account('2100', 'Payables', 'liability', { systemKey: 'payables' }),
    staffAdvances: await account('1150', 'Staff advances', 'asset', {
      systemKey: 'staff_advances',
    }),
    reimbursementPayable: await account('2150', 'Staff reimbursement payable', 'liability', {
      systemKey: 'reimbursement_payable',
    }),
    fuel: await account('5120', 'Fuel', 'expense'),
  };
  const category = await one(
    client,
    `INSERT INTO expense_categories (name, expense_account_id) VALUES ('Fuel', $1) RETURNING id`,
    [accounts.fuel],
  );
  return { departmentId, users, periodId: period.id, accounts, categoryId: category.id };
}

export async function addClaim(db, base, claimantId) {
  const { rows } = await db.query(
    `INSERT INTO expense_claims (ref_no, claim_type, claimant_id, department_id, purpose, total_kobo, created_by)
     VALUES (next_number('claim'), 'reimbursement', $1, $2, 'Taxi', 1200000, $1) RETURNING id`,
    [claimantId, base.departmentId],
  );
  await db.query(
    `INSERT INTO expense_claim_lines (claim_id, line_no, category_id, amount_kobo, expense_date, receipt_type)
     VALUES ($1, 1, $2, 1200000, '2027-02-03', 'e_receipt')`,
    [rows[0].id, base.categoryId],
  );
  return rows[0].id;
}

/**
 * Creates a journal the way the API will: draft entry, then lines, then the
 * final status. `lines` is a list of [accountId, debitKobo, creditKobo].
 */
export async function addJournal(client, base, lines, opts = {}) {
  const entry = await one(
    client,
    `INSERT INTO journal_entries (entry_no, entry_date, period_id, source_type, source_id, created_by)
     VALUES (next_number('journal_entry'), $1, $2, $3, $4, $5) RETURNING id`,
    [
      opts.entryDate ?? '2027-02-10',
      opts.periodId ?? base.periodId,
      opts.sourceType ?? 'manual',
      opts.sourceId ?? null,
      base.users.bookkeeper,
    ],
  );
  let lineNo = 1;
  for (const [accountId, debit, credit] of lines) {
    await client.query(
      `INSERT INTO journal_lines (entry_id, line_no, account_id, debit_kobo, credit_kobo)
       VALUES ($1, $2, $3, $4, $5)`,
      [entry.id, lineNo++, accountId, debit, credit],
    );
  }
  if ((opts.status ?? 'posted') === 'posted') {
    await client.query(
      `UPDATE journal_entries SET status = 'posted', posted_by = $2, posted_at = now() WHERE id = $1`,
      [entry.id, base.users.bookkeeper],
    );
  }
  return entry.id;
}
