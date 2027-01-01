import { createHash } from 'node:crypto';
import { canonicalize } from './canonical.js';

// Version tag. If the hashed format ever changes, new entries get a new tag
// and old entries are still checked with the old rules.
export const HASH_VERSION = 'finco-audit-v1';

// The first entry links to 64 zeros (as audit_chain_head() returns).
export const GENESIS_HASH = '0'.repeat(64);

const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

/**
 * Hash of one audit entry. Every field the SRS lists (FR-13) is covered:
 * sequence, time, actor, action, record reference, old and new values,
 * reason and the previous entry's hash.
 */
export function hashEntry(entry) {
  return sha256(
    canonicalize({
      v: HASH_VERSION,
      seq_no: String(entry.seqNo),
      occurred_at: new Date(entry.occurredAt).toISOString(),
      actor_id: entry.actorId == null ? null : String(entry.actorId),
      action: entry.action,
      record_type: entry.recordType,
      record_id: String(entry.recordId),
      old_values: entry.oldValues ?? null,
      new_values: entry.newValues ?? null,
      reason: entry.reason ?? null,
      prev_hash: entry.prevHash,
    }),
  );
}

/** Turns an audit_log_entries row (as pg returns it) into the hashed shape. */
export function entryFromRow(row) {
  return {
    seqNo: row.seq_no,
    occurredAt: row.occurred_at,
    actorId: row.actor_id,
    action: row.action,
    recordType: row.record_type,
    recordId: row.record_id,
    oldValues: row.old_values,
    newValues: row.new_values,
    reason: row.reason,
    prevHash: row.prev_hash,
  };
}

/**
 * Checks a run of rows in sequence order: each hash must match its contents,
 * each row must link to the one before it, and sequence numbers must not skip.
 * Returns the seq_no of the first broken entry, or null if all are intact.
 * The full verifier (FR-16) builds on this.
 */
export function findFirstBroken(rows, { prevHash = GENESIS_HASH, prevSeq = 0 } = {}) {
  let expectedPrev = prevHash;
  let expectedSeq = prevSeq + 1;
  for (const row of rows) {
    const seq = Number(row.seq_no);
    if (
      seq !== expectedSeq ||
      row.prev_hash !== expectedPrev ||
      hashEntry(entryFromRow(row)) !== row.hash
    ) {
      return seq === expectedSeq ? seq : expectedSeq;
    }
    expectedPrev = row.hash;
    expectedSeq += 1;
  }
  return null;
}
