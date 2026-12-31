import { describeDb, withRollback, expectDbError, seedBase, addUser, addClaim } from './helpers.js';

const addStep = (db, claimId, level, role, approverId) =>
  db.query(
    `INSERT INTO approval_steps (claim_id, level, required_role, approver_id)
     VALUES ($1, $2, $3, $4)`,
    [claimId, level, role, approverId],
  );

describeDb('approval rules enforced by the database', () => {
  it('protects a claim entered by someone other than the claimant', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const id = await addClaim(db, base, base.users.claimant);
      const manager = base.users.line_manager;
      await db.query('UPDATE expense_claims SET created_by = $1 WHERE id = $2', [manager, id]);
      await expectDbError(db, () => addStep(db, id, 1, 'line_manager', manager), /BR-01/);
    });
  });

  it('keeps approved bill history and applies BR-02 across rounds', async () => {
    await withRollback(async (db) => {
      const { users } = await seedBase(db);
      const { rows } = await db.query(
        `WITH supplier AS (INSERT INTO suppliers (name) VALUES ('Sample') RETURNING id)
         INSERT INTO supplier_bills
           (ref_no, supplier_id, bill_date, due_date, subtotal_kobo, total_kobo, created_by)
         SELECT 'B-2', id, CURRENT_DATE, CURRENT_DATE, 100, 100, $1 FROM supplier RETURNING id`,
        [users.bookkeeper],
      );
      const bill = rows[0].id;
      const first = users.line_manager;
      await db.query(
        `INSERT INTO approval_steps (bill_id, level, required_role, approver_id, decision, decided_at)
         VALUES ($1, 1, 'line_manager', $2, 'approved', now())`,
        [bill, first],
      );
      await expectDbError(
        db,
        () => db.query("UPDATE approval_steps SET decision = 'pending' WHERE bill_id = $1", [bill]),
        /BR-02/,
      );
      await db.query("UPDATE users SET role = 'general_manager' WHERE id = $1", [first]);
      const approve = (user) =>
        db.query(
          `INSERT INTO approval_steps
             (bill_id, round, level, required_role, approver_id, decision, decided_at)
           VALUES ($1, 2, 2, 'general_manager', $2, 'approved', now())`,
          [bill, user],
        );
      await expectDbError(db, () => approve(first), /BR-02/);
      expect((await approve(users.general_manager)).rowCount).toBe(1);
    });
  });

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
