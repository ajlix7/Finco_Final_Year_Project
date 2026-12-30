import {
  describeDb,
  withRollback,
  checkNow,
  expectDbError,
  seedBase,
  addUser,
  addJournal,
} from './helpers.js';

async function addAdvance(db, base, amountKobo, opts = {}) {
  const claimantId = opts.claimantId ?? base.users.claimant;
  const { rows } = await db.query(
    `INSERT INTO cash_advances (ref_no, claimant_id, department_id, amount_kobo, purpose,
                                expected_retirement_date, status, created_by)
     VALUES (next_number('cash_advance'), $1, $2, $3, 'Port clearance trip', '2027-02-20', 'approved', $1)
     RETURNING id`,
    [claimantId, base.departmentId, amountKobo],
  );
  return rows[0].id;
}

async function addClaim(db, base, opts) {
  const { rows } = await db.query(
    `INSERT INTO expense_claims (ref_no, claim_type, claimant_id, department_id, advance_id,
                                 purpose, total_kobo, returned_cash_kobo, created_by)
     VALUES (next_number('claim'), $1, $2, $3, $4, 'Field trip', $5, $6, $2) RETURNING id`,
    [
      opts.type ?? 'reimbursement',
      opts.claimantId ?? base.users.claimant,
      base.departmentId,
      opts.advanceId ?? null,
      opts.totalKobo,
      opts.returnedKobo ?? 0,
    ],
  );
  const claimId = rows[0].id;
  let lineNo = 1;
  for (const amount of opts.lines ?? []) {
    await db.query(
      `INSERT INTO expense_claim_lines (claim_id, line_no, category_id, amount_kobo, expense_date, receipt_type)
       VALUES ($1, $2, $3, $4, '2027-02-03', 'pos_slip')`,
      [claimId, lineNo++, base.categoryId, amount],
    );
  }
  return claimId;
}

describeDb('claim rules enforced by the database', () => {
  it('accepts a claim whose total equals its lines', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      await addClaim(db, base, { totalKobo: 1200000, lines: [1200000] });
      await checkNow(db);
    });
  });

  it('refuses a claim whose total does not equal its lines', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      await expectDbError(
        db,
        async () => {
          await addClaim(db, base, { totalKobo: 1500000, lines: [1200000] });
          await checkNow(db);
        },
        /does not equal its lines/,
      );
    });
  });

  it('refuses a claim with no lines', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      await expectDbError(
        db,
        async () => {
          await addClaim(db, base, { totalKobo: 0, lines: [] });
          await checkNow(db);
        },
        /has no lines/,
      );
    });
  });

  it('accepts a retirement where spent + returned equals the advance', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      // ₦150,000 advance; spent ₦62,000 + ₦45,500 + ₦18,000 + ₦6,500; returned ₦18,000
      const advanceId = await addAdvance(db, base, 15000000);
      await addClaim(db, base, {
        type: 'advance_retirement',
        advanceId,
        totalKobo: 13200000,
        returnedKobo: 1800000,
        lines: [6200000, 4550000, 1800000, 650000],
      });
      await checkNow(db);
    });
  });

  it('refuses a retirement that does not balance with its advance', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const advanceId = await addAdvance(db, base, 15000000);
      await expectDbError(
        db,
        async () => {
          // Spent more than the advance: the extra must go in a separate claim.
          await addClaim(db, base, {
            type: 'advance_retirement',
            advanceId,
            totalKobo: 16000000,
            lines: [16000000],
          });
          await checkNow(db);
        },
        /does not balance/,
      );
    });
  });

  it("refuses a retirement of someone else's advance", async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const other = await addUser(db, 'claimant', { departmentId: base.departmentId });
      const advanceId = await addAdvance(db, base, 1000000, { claimantId: other });
      await expectDbError(
        db,
        async () => {
          await addClaim(db, base, {
            type: 'advance_retirement',
            advanceId,
            totalKobo: 1000000,
            lines: [1000000],
          });
          await checkNow(db);
        },
        /belongs to another staff member/,
      );
    });
  });

  it('refuses a reimbursement that names an advance', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const advanceId = await addAdvance(db, base, 1000000);
      await expectDbError(
        db,
        () =>
          addClaim(db, base, {
            type: 'reimbursement',
            advanceId,
            totalKobo: 1000000,
            lines: [1000000],
          }),
        /expense_claims_check/,
      );
    });
  });

  it('allows "no receipt" only with a written declaration (FR-04.1)', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const claimId = await addClaim(db, base, { totalKobo: 650000 });
      const insertLine = (declaration) =>
        db.query(
          `INSERT INTO expense_claim_lines (claim_id, line_no, category_id, amount_kobo, expense_date,
                                            receipt_type, no_receipt_declaration)
           VALUES ($1, 1, $2, 650000, '2027-02-04', 'none', $3)`,
          [claimId, base.categoryId, declaration],
        );
      await expectDbError(db, () => insertLine(null), /expense_claim_lines_check/);
      await expectDbError(db, () => insertLine('   '), /expense_claim_lines_check/);
      await insertLine('Bought from a roadside seller with no receipt.');
      await checkNow(db);
    });
  });

  it('issues an advance only to an active staff member (BR-11)', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const inactive = await addUser(db, 'claimant', {
        departmentId: base.departmentId,
        isActive: false,
      });
      const advanceId = await addAdvance(db, base, 1000000, { claimantId: inactive });
      const entryId = await addJournal(
        db,
        base,
        [
          [base.accounts.staffAdvances, 1000000, 0],
          [base.accounts.bank, 0, 1000000],
        ],
        { sourceType: 'cash_advance', sourceId: advanceId },
      );
      await expectDbError(
        db,
        () =>
          db.query(
            `UPDATE cash_advances SET status = 'issued', issue_entry_id = $2, issued_by = $3, issued_at = now()
              WHERE id = $1`,
            [advanceId, entryId, base.users.bookkeeper],
          ),
        /staff member is inactive/,
      );
    });
  });

  it('marks a claim paid only with a payment record (BR-11)', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const claimId = await addClaim(db, base, { totalKobo: 1200000, lines: [1200000] });
      await expectDbError(
        db,
        () => db.query(`UPDATE expense_claims SET status = 'paid' WHERE id = $1`, [claimId]),
        /expense_claims_check/,
      );
    });
  });
});
