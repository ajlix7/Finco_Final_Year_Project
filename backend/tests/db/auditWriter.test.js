import { findFirstBroken, hashEntry, entryFromRow, record } from '../../src/modules/audit/index.js';
import { describeDb, withRollback, seedBase } from './helpers.js';

// TC-4.6-01 (FR-13): each tracked action writes a linked audit entry with
// sequence, time, actor, action, record reference and the previous entry's
// hash; a failed transaction saves nothing.

const rowsFrom = async (db, fromSeq) =>
  (await db.query('SELECT * FROM audit_log_entries WHERE seq_no >= $1 ORDER BY seq_no', [fromSeq]))
    .rows;

describeDb('audit writer (TC-4.6-01)', () => {
  it('writes an entry with every FR-13 field, linked to the previous entry', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const head = (await db.query('SELECT seq_no, hash FROM audit_chain_head()')).rows[0];
      const at = new Date('2027-02-10T08:30:00.123Z');

      const written = await record(db, {
        actorId: base.users.bookkeeper,
        action: 'test.role_changed',
        recordType: 'users',
        recordId: base.users.claimant,
        oldValues: { role: 'claimant' },
        newValues: { role: 'bookkeeper' },
        reason: 'promotion',
        occurredAt: at,
      });

      const [row] = await rowsFrom(db, written.seqNo);
      expect(Number(row.seq_no)).toBe(Number(head.seq_no) + 1);
      expect(row.occurred_at.toISOString()).toBe(at.toISOString());
      expect(String(row.actor_id)).toBe(String(base.users.bookkeeper));
      expect(row.action).toBe('test.role_changed');
      expect(row.record_type).toBe('users');
      expect(row.record_id).toBe(String(base.users.claimant));
      expect(row.old_values).toEqual({ role: 'claimant' });
      expect(row.new_values).toEqual({ role: 'bookkeeper' });
      expect(row.reason).toBe('promotion');
      expect(row.prev_hash).toBe(head.hash);
      // The stored hash can be rebuilt from the stored row (what the verifier does).
      expect(hashEntry(entryFromRow(row))).toBe(row.hash);
    });
  });

  it('links consecutive entries into a chain that checks out', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const first = await record(db, {
        actorId: base.users.bookkeeper,
        action: 'test.created',
        recordType: 'test',
        recordId: 1,
        newValues: { amount_kobo: '1500000', note: 'Fuel' },
      });
      await record(db, {
        actorId: base.users.line_manager,
        action: 'test.approved',
        recordType: 'test',
        recordId: 1,
      });
      await record(db, { actorId: null, action: 'test.system', recordType: 'test', recordId: 2 });

      const rows = await rowsFrom(db, first.seqNo);
      expect(rows).toHaveLength(3);
      expect(rows[1].prev_hash).toBe(rows[0].hash);
      expect(rows[2].prev_hash).toBe(rows[1].hash);
      expect(findFirstBroken(rows, { prevHash: rows[0].prev_hash, prevSeq: first.seqNo - 1 })).toBe(
        null,
      );
    });
  });

  it('detects an entry changed after it was written', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const first = await record(db, {
        actorId: base.users.bookkeeper,
        action: 'test.created',
        recordType: 'test',
        recordId: 1,
        newValues: { bank_account_no: '0123456789' },
      });
      await record(db, { actorId: null, action: 'test.next', recordType: 'test', recordId: 1 });
      const rows = await rowsFrom(db, first.seqNo);
      rows[0] = { ...rows[0], new_values: { bank_account_no: '9999999999' } };
      expect(findFirstBroken(rows, { prevHash: rows[0].prev_hash, prevSeq: first.seqNo - 1 })).toBe(
        first.seqNo,
      );
    });
  });

  it('saves nothing when the surrounding transaction fails', async () => {
    await withRollback(async (db) => {
      const base = await seedBase(db);
      const before = (await db.query('SELECT seq_no, hash FROM audit_chain_head()')).rows[0];

      await db.query('SAVEPOINT business_change');
      await db.query(`UPDATE users SET full_name = 'Changed' WHERE id = $1`, [base.users.claimant]);
      await record(db, {
        actorId: base.users.bookkeeper,
        action: 'test.must_not_survive',
        recordType: 'users',
        recordId: base.users.claimant,
      });
      // The posting fails before commit: roll back the whole unit of work.
      await db.query('ROLLBACK TO SAVEPOINT business_change');

      const after = (await db.query('SELECT seq_no, hash FROM audit_chain_head()')).rows[0];
      expect(after).toEqual(before);
      const leftovers = await db.query(
        `SELECT count(*)::int AS n FROM audit_log_entries WHERE action = 'test.must_not_survive'`,
      );
      expect(leftovers.rows[0].n).toBe(0);
      const user = await db.query('SELECT full_name FROM users WHERE id = $1', [
        base.users.claimant,
      ]);
      expect(user.rows[0].full_name).not.toBe('Changed');
    });
  });

  it('refuses incomplete entries and non-whole amounts', async () => {
    await withRollback(async (db) => {
      await expect(record(db, { action: 'x', recordType: 'test' })).rejects.toThrow(/record id/);
      await expect(
        record(db, { action: 'x', recordType: 'test', recordId: 1, newValues: { naira: 1.5 } }),
      ).rejects.toThrow(/whole numbers/);
    });
  });
});
