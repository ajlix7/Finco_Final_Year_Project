import { AppError } from '../../shared/errors/AppError.js';
import { openFlagIds, roleAtLevel, verifyClaimRoute } from './routing.js';

export const approverRoles = Object.values(roleAtLevel);

// SQL identifiers come exclusively from this internal mapping.
const sources = {
  claim: {
    table: 'expense_claims',
    link: 'claim_id',
    owner: 'claimant_id',
    journal: 'posting_entry_id',
    source: 'expense_claim',
  },
  bill: {
    table: 'supplier_bills',
    link: 'bill_id',
    owner: 'created_by',
    journal: 'entry_id',
    source: 'supplier_bill',
  },
};

function forbidden() {
  throw new AppError(403, 'APPROVAL_FORBIDDEN', 'You cannot approve this record at this level');
}

function conflict() {
  throw new AppError(409, 'APPROVAL_CONFLICT', 'No valid pending approval at this step');
}

// FR-02 applies to the record, including approvals in an earlier submission round.
function checkDuties(actor, record, current, history) {
  if (record.owner_id === actor.id || record.created_by === actor.id) forbidden();
  if (
    history.some(
      (step) =>
        step.decision === 'approved' &&
        step.approver_id === actor.id &&
        step.level !== current.level,
    )
  ) {
    forbidden();
  }
  if (current.required_role !== actor.role) forbidden();
  if (current.approver_id !== null && current.approver_id !== actor.id) forbidden();
  // No guessed first reviewer for a bill while OPEN-02 is outstanding.
  if (current.level === 1 && current.approver_id !== actor.id) forbidden();
}

// The record lock serialises competing approvals. All validation precedes
// writes, and the caller rolls back the entire transaction on any failure.
export function approveAction(kind, postApproved, readOverBudget) {
  const { table, link, owner, journal, source } = sources[kind];
  return async (db, actor, req) => {
    const { id } = req.params;
    if (!/^[1-9][0-9]{0,18}$/.test(id) || BigInt(id) > 9223372036854775807n) {
      throw new AppError(400, 'INVALID_ID', 'Invalid record ID');
    }
    const { rows } = await db.query(
      `SELECT ${owner} AS owner_id, created_by, total_kobo, round, current_level,
              status, ${journal} AS entry_id
       FROM ${table} WHERE id = $1 FOR UPDATE`,
      [id],
    );
    const record = rows[0];
    if (!record) throw new AppError(404, 'NOT_FOUND', 'Record not found');
    if (record.status !== 'awaiting_approval' || record.entry_id !== null) conflict();

    const history = await db.query(
      `SELECT id, round, level, required_role, approver_id, decision FROM approval_steps
       WHERE ${link} = $1 ORDER BY round, level FOR UPDATE`,
      [id],
    );
    const steps = history.rows.filter((step) => step.round === record.round);
    const pending = steps.filter((step) => step.decision === 'pending');
    const [current, next] = pending;
    if (
      !current ||
      current.level !== record.current_level ||
      steps[0].level !== 1 ||
      steps.some(
        (step) =>
          step.required_role !== roleAtLevel[step.level] ||
          step.decision !== (step.level < current.level ? 'approved' : 'pending'),
      )
    ) {
      conflict();
    }
    checkDuties(actor, record, current, history.rows);

    const flagIds = await openFlagIds(db, kind, id);
    if (kind === 'claim') {
      await verifyClaimRoute(
        db,
        id,
        record,
        steps,
        flagIds,
        readOverBudget,
        !next && Boolean(postApproved),
      );
    }
    let reason = null;
    if (flagIds.length) {
      if (!steps.some((step) => step.level === 2)) conflict();
      const input = req.body?.overrideReason;
      if (typeof input !== 'string' || !input.trim()) {
        throw new AppError(400, 'REASON_REQUIRED', 'A flag override requires a written reason');
      }
      reason = input.trim();
    }
    if (!next && !postApproved) {
      throw new AppError(503, 'POSTING_UNAVAILABLE', 'Final approval requires ledger posting');
    }

    await db.query(
      `UPDATE approval_steps SET decision = 'approved', decided_at = clock_timestamp(),
         approver_id = $2, override_reason = $3 WHERE id = $1`,
      [current.id, actor.id, reason],
    );
    if (next) {
      await db.query(`UPDATE ${table} SET current_level = $2 WHERE id = $1`, [id, next.level]);
      return { status: 'awaiting_approval', currentLevel: next.level };
    }

    // FR-07/FR-26 supply the posting implementation on this same connection.
    // A missing, draft or unrelated journal cannot complete the approval.
    const entryId = await postApproved(db, { source, id, actorId: actor.id });
    const updated = await db.query(
      `UPDATE ${table} SET status = 'approved', current_level = NULL, ${journal} = $2
       WHERE id = $1 AND EXISTS (
         SELECT 1 FROM journal_entries
         WHERE id = $2 AND source_type = $3 AND source_id = $1 AND status = 'posted'
       )`,
      [id, entryId, source],
    );
    if (!updated.rowCount) conflict();
    return { status: 'approved', entryId };
  };
}
