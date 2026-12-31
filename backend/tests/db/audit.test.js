import { createHash } from 'node:crypto';
import { describeDb, hasOwnerUrl, withRollback, expectDbError, seedBase } from './helpers.js';

// A stand-in for the real hashing code, which comes with the audit module.
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

async function appendEntry(db, actorId, action) {
  const { rows } = await db.query('SELECT seq_no, hash FROM audit_chain_head()');
  const seqNo = Number(rows[0].seq_no) + 1;
  const prevHash = rows[0].hash;
  const hash = sha256(JSON.stringify({ seqNo, actorId, action }) + prevHash);
  await db.query(
    `INSERT INTO audit_log_entries (seq_no, actor_id, action, record_type, record_id, prev_hash, hash)
     VALUES ($1, $2, $3, 'test', '1', $4, $5)`,
    [seqNo, actorId, action, prevHash, hash],
  );
  return { seqNo, hash };
}

describeDb('audit trail rules enforced by the database', () => {
  it('accepts entries that continue the chain', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const first = await appendEntry(db, base.users.bookkeeper, 'create');
      const second = await appendEntry(db, base.users.bookkeeper, 'approve');
      expect(second.seqNo).toBe(first.seqNo + 1);
    });
  });

  it('reports the chain head: 0 and a zero hash when empty, else the last entry', async () => {
    await withRollback(async (db) => {
      const { rows } = await db.query('SELECT seq_no, hash FROM audit_chain_head()');
      // API tests commit real audit entries, so the chain may not be empty.
      const last = await db.query(
        'SELECT seq_no, hash FROM audit_log_entries ORDER BY seq_no DESC LIMIT 1',
      );
      const expected = last.rows[0] ?? { seq_no: '0', hash: '0'.repeat(64) };
      expect(String(rows[0].seq_no)).toBe(String(expected.seq_no));
      expect(rows[0].hash).toBe(expected.hash);
    });
  });

  it('refuses a gap in sequence numbers', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const first = await appendEntry(db, base.users.bookkeeper, 'create');
      await expectDbError(
        db,
        () =>
          db.query(
            `INSERT INTO audit_log_entries (seq_no, action, record_type, record_id, prev_hash, hash)
             VALUES ($1, 'create', 'test', '1', $2, $3)`,
            [first.seqNo + 2, first.hash, sha256('gap')],
          ),
        /seq_no must be/,
      );
    });
  });

  it('refuses an entry that does not link to the previous hash', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const first = await appendEntry(db, base.users.bookkeeper, 'create');
      await expectDbError(
        db,
        () =>
          db.query(
            `INSERT INTO audit_log_entries (seq_no, action, record_type, record_id, prev_hash, hash)
             VALUES ($1, 'create', 'test', '1', $2, $3)`,
            [first.seqNo + 1, sha256('not the previous hash'), sha256('x')],
          ),
        /prev_hash does not match/,
      );
    });
  });

  it('gives the API user no right to change or delete audit entries', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      await appendEntry(db, base.users.bookkeeper, 'create');
      await expectDbError(
        db,
        () => db.query(`UPDATE audit_log_entries SET action = 'edited'`),
        /permission denied/,
      );
      await expectDbError(db, () => db.query('DELETE FROM audit_log_entries'), /permission denied/);
      await expectDbError(db, () => db.query('TRUNCATE audit_log_entries'), /permission denied/);
    });
  });

  it('gives the API user no right to delete from any table (FR-14)', async () => {
    await withRollback(async (db) => {
      await seedBase(db);
      for (const table of [
        'users',
        'journal_entries',
        'expense_claims',
        'invoices',
        'supplier_bills',
      ]) {
        await expectDbError(db, () => db.query(`DELETE FROM ${table}`), /permission denied/);
      }
    });
  });

  (hasOwnerUrl ? it : it.skip)('blocks changes even for the table owner', async () => {
    await withRollback(
      async (db) => {
        const base = await seedBase(db);
        await appendEntry(db, base.users.bookkeeper, 'create');
        await expectDbError(
          db,
          () => db.query(`UPDATE audit_log_entries SET action = 'edited'`),
          /append-only/,
        );
        await expectDbError(db, () => db.query('DELETE FROM audit_log_entries'), /append-only/);
        await expectDbError(
          db,
          () => db.query('TRUNCATE audit_log_entries CASCADE'),
          /append-only/,
        );
      },
      { asOwner: true },
    );
  });
});
