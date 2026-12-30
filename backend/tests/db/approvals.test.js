import { describeDb, withRollback, expectDbError, seedBase, addUser } from './helpers.js';

async function addClaim(db, base, claimantId) {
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

const addStep = (db, claimId, level, role, approverId) =>
  db.query(
    `INSERT INTO approval_steps (claim_id, level, required_role, approver_id)
     VALUES ($1, $2, $3, $4)`,
    [claimId, level, role, approverId],
  );

describeDb('approval rules enforced by the database', () => {
  it('accepts the normal routing: line manager, then general manager', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const claimId = await addClaim(db, base, base.users.claimant);
      await addStep(db, claimId, 1, 'line_manager', base.users.line_manager);
      await addStep(db, claimId, 2, 'general_manager', base.users.general_manager);
    });
  });

  it('refuses self-approval (BR-01)', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      // A line manager submits their own claim, then tries to approve it.
      const claimId = await addClaim(db, base, base.users.line_manager);
      await expectDbError(
        db,
        () => addStep(db, claimId, 1, 'line_manager', base.users.line_manager),
        /BR-01/,
      );
    });
  });

  it('refuses the same approver at two levels (BR-02)', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const claimId = await addClaim(db, base, base.users.claimant);
      await addStep(db, claimId, 2, 'general_manager', base.users.general_manager);
      await expectDbError(
        db,
        () => addStep(db, claimId, 3, 'general_manager', base.users.general_manager),
        /BR-02/,
      );
    });
  });

  it('refuses an approver without the role the level needs', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const claimId = await addClaim(db, base, base.users.claimant);
      await expectDbError(
        db,
        () => addStep(db, claimId, 1, 'line_manager', base.users.bookkeeper),
        /needs a line_manager/,
      );
    });
  });

  it('refuses an inactive approver', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const claimId = await addClaim(db, base, base.users.claimant);
      const inactive = await addUser(db, 'line_manager', { isActive: false });
      await expectDbError(
        db,
        () => addStep(db, claimId, 1, 'line_manager', inactive),
        /inactive user/,
      );
    });
  });

  it('requires a reason to reject or return (FR-33)', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const claimId = await addClaim(db, base, base.users.claimant);
      await expectDbError(
        db,
        () =>
          db.query(
            `INSERT INTO approval_steps (claim_id, level, required_role, approver_id, decision, decided_at)
             VALUES ($1, 1, 'line_manager', $2, 'rejected', now())`,
            [claimId, base.users.line_manager],
          ),
        /approval_steps_check/,
      );
    });
  });

  it('links a step to exactly one record', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const claimId = await addClaim(db, base, base.users.claimant);
      const { rows } = await db.query(
        `INSERT INTO cash_advances (ref_no, claimant_id, department_id, amount_kobo, purpose,
                                    expected_retirement_date, created_by)
         VALUES ('ADV-T1', $1, $2, 100, 'x', '2027-02-20', $1) RETURNING id`,
        [base.users.claimant, base.departmentId],
      );
      await expectDbError(
        db,
        () =>
          db.query(
            `INSERT INTO approval_steps (claim_id, advance_id, level, required_role) VALUES ($1, $2, 1, 'line_manager')`,
            [claimId, rows[0].id],
          ),
        /approval_steps_check/,
      );
    });
  });
});
