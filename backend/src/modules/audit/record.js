import { hashEntry } from './chain.js';

/**
 * Adds one entry to the hash-chained audit trail (FR-13).
 *
 * Call it with the same `client` as the business change, inside its
 * transaction, so both commit together or not at all. audit_chain_head()
 * takes a lock that lasts until the transaction ends, so two writers can
 * never claim the same place in the chain.
 *
 * Values must never include password hashes or tokens. For an edit, pass only
 * the fields that changed. For a creation, pass every audited field (the
 * verifier rebuilds expected values from them).
 *
 * @param {import('pg').PoolClient} client
 * @param {object} entry
 * @param {number|string|null} entry.actorId  user who acted (null for the system)
 * @param {string} entry.action               e.g. 'user.created', 'claim.approved'
 * @param {string} entry.recordType           e.g. 'users', 'expense_claims'
 * @param {number|string} entry.recordId
 * @param {object|null} [entry.oldValues]
 * @param {object|null} [entry.newValues]
 * @param {string|null} [entry.reason]
 * @param {Date} [entry.occurredAt]           defaults to now
 */
export async function record(client, entry) {
  if (!entry?.action || !entry.recordType || entry.recordId == null) {
    throw new TypeError('An audit entry needs an action, a record type and a record id');
  }
  const { rows } = await client.query('SELECT seq_no, hash FROM audit_chain_head()');
  const head = rows[0];

  // Millisecond precision, so the value read back from PostgreSQL is identical.
  const occurredAt = new Date(Math.floor((entry.occurredAt ?? new Date()).getTime()));
  const full = {
    seqNo: Number(head.seq_no) + 1,
    occurredAt,
    actorId: entry.actorId ?? null,
    action: entry.action,
    recordType: entry.recordType,
    recordId: String(entry.recordId),
    oldValues: entry.oldValues ?? null,
    newValues: entry.newValues ?? null,
    reason: entry.reason ?? null,
    prevHash: head.hash,
  };
  const hash = hashEntry(full);

  await client.query(
    `INSERT INTO audit_log_entries
       (seq_no, occurred_at, actor_id, action, record_type, record_id,
        old_values, new_values, reason, prev_hash, hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      full.seqNo,
      full.occurredAt.toISOString(),
      full.actorId,
      full.action,
      full.recordType,
      full.recordId,
      full.oldValues === null ? null : JSON.stringify(full.oldValues),
      full.newValues === null ? null : JSON.stringify(full.newValues),
      full.reason,
      full.prevHash,
      hash,
    ],
  );
  return { seqNo: full.seqNo, hash };
}
