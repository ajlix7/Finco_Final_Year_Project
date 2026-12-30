import { describeDb, withRollback, expectDbError } from './helpers.js';

describeDb('document numbers', () => {
  it('formats numbers with at least four digits', async () => {
    await withRollback(async (db) => {
      await db.query(`UPDATE number_sequences SET next_value = 142 WHERE name = 'claim'`);
      const a = await db.query(`SELECT next_number('claim') AS n`);
      const b = await db.query(`SELECT next_number('claim') AS n`);
      expect(a.rows[0].n).toBe('CLM-0142');
      expect(b.rows[0].n).toBe('CLM-0143');
    });
  });

  it('never truncates numbers above 9999', async () => {
    await withRollback(async (db) => {
      await db.query(`UPDATE number_sequences SET next_value = 12345 WHERE name = 'invoice'`);
      const { rows } = await db.query(`SELECT next_number('invoice') AS n`);
      expect(rows[0].n).toBe('INV-12345');
    });
  });

  it('gives a number back when its transaction rolls back (no gaps)', async () => {
    let before;
    await withRollback(async (db) => {
      before = (await db.query(`SELECT next_value FROM number_sequences WHERE name = 'invoice'`))
        .rows[0].next_value;
      await db.query(`SELECT next_number('invoice')`);
    });
    await withRollback(async (db) => {
      const after = (
        await db.query(`SELECT next_value FROM number_sequences WHERE name = 'invoice'`)
      ).rows[0].next_value;
      expect(after).toBe(before);
    });
  });

  it('refuses an unknown sequence', async () => {
    await withRollback(async (db) => {
      await expectDbError(
        db,
        () => db.query(`SELECT next_number('nope')`),
        /Unknown number sequence/,
      );
    });
  });
});
