import {
  describeDb,
  withRollback,
  checkNow,
  expectDbError,
  seedBase,
  addJournal,
} from './helpers.js';

describeDb('ledger rules enforced by the database', () => {
  it('posts a balanced journal', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const id = await addJournal(db, base, [
        [base.accounts.fuel, 4550000, 0],
        [base.accounts.bank, 0, 4550000],
      ]);
      await checkNow(db);
      const { rows } = await db.query('SELECT status FROM journal_entries WHERE id = $1', [id]);
      expect(rows[0].status).toBe('posted');
    });
  });

  it('refuses a journal whose debits and credits differ (FR-08)', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      await expectDbError(
        db,
        async () => {
          await addJournal(db, base, [
            [base.accounts.fuel, 4550000, 0],
            [base.accounts.bank, 0, 4500000],
          ]);
          await checkNow(db);
        },
        /does not balance/,
      );
    });
  });

  it('refuses a journal with only one line', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      await expectDbError(
        db,
        async () => {
          await addJournal(db, base, [[base.accounts.fuel, 100, 0]]);
          await checkNow(db);
        },
        /does not balance/,
      );
    });
  });

  it('refuses a line that is both a debit and a credit', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      await expectDbError(
        db,
        () => addJournal(db, base, [[base.accounts.fuel, 100, 100]], { status: 'draft' }),
        /journal_lines_check/,
      );
    });
  });

  it('never lets a posted journal change', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const id = await addJournal(db, base, [
        [base.accounts.fuel, 100, 0],
        [base.accounts.bank, 0, 100],
      ]);
      await expectDbError(
        db,
        () => db.query(`UPDATE journal_entries SET memo = 'edited' WHERE id = $1`, [id]),
        /cannot be changed/,
      );
      await expectDbError(
        db,
        () =>
          db.query(
            `INSERT INTO journal_lines (entry_id, line_no, account_id, debit_kobo) VALUES ($1, 9, $2, 5)`,
            [id, base.accounts.fuel],
          ),
        /only change while the entry is a draft/,
      );
      await expectDbError(
        db,
        () =>
          db.query(
            `UPDATE journal_lines SET debit_kobo = 999 WHERE entry_id = $1 AND line_no = 1`,
            [id],
          ),
        /only change while the entry is a draft/,
      );
    });
  });

  it('refuses any posting into a closed period (FR-34, BR-10)', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      await db.query(
        `UPDATE accounting_periods
            SET tb_confirmed_by = $2, tb_confirmed_at = now(),
                status = 'closed', closed_by = $3, closed_at = now()
          WHERE id = $1`,
        [base.periodId, base.users.bookkeeper, base.users.general_manager],
      );
      await expectDbError(
        db,
        () =>
          addJournal(db, base, [
            [base.accounts.fuel, 100, 0],
            [base.accounts.bank, 0, 100],
          ]),
        /is closed/,
      );
    });
  });

  it('refuses to close a period before the trial balance is confirmed', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      await expectDbError(
        db,
        () =>
          db.query(
            `UPDATE accounting_periods SET status = 'closed', closed_by = $2, closed_at = now() WHERE id = $1`,
            [base.periodId, base.users.general_manager],
          ),
        /accounting_periods_check/,
      );
    });
  });

  it('refuses an entry dated outside its period', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      await expectDbError(
        db,
        () =>
          addJournal(
            db,
            base,
            [
              [base.accounts.fuel, 100, 0],
              [base.accounts.bank, 0, 100],
            ],
            { entryDate: '2027-03-01' },
          ),
        /outside period/,
      );
    });
  });

  it('posts each source document only once', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const lines = [
        [base.accounts.fuel, 100, 0],
        [base.accounts.bank, 0, 100],
      ];
      await addJournal(db, base, lines, { sourceType: 'invoice', sourceId: 42 });
      await expectDbError(
        db,
        () => addJournal(db, base, lines, { sourceType: 'invoice', sourceId: 42 }),
        /journal_entries_source_key/,
      );
    });
  });

  it('refuses overlapping accounting periods', async () => {
    await withRollback(async (db) => {
      await seedBase(db);
      await expectDbError(
        db,
        () =>
          db.query(
            `INSERT INTO accounting_periods (name, start_date, end_date)
             VALUES ('overlap', '2027-02-15', '2027-03-14')`,
          ),
        /overlaps/,
      );
    });
  });
});
