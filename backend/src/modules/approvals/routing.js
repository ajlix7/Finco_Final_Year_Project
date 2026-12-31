import { AppError } from '../../shared/errors/AppError.js';

export const roleAtLevel = { 1: 'line_manager', 2: 'general_manager', 3: 'chief_executive' };

function unavailable(message) {
  throw new AppError(409, 'ROUTING_INCOMPLETE', message);
}

function kobo(value) {
  if (typeof value !== 'string' || !/^[0-9]{1,19}$/.test(value)) {
    unavailable('Approval thresholds must be configured in whole kobo');
  }
  return BigInt(value);
}

// TC-4.3-03. "Above" is strict until the team settles equality in TBD-01.
// An empty route means blocked, never automatic approval.
export function claimLevels({ total, a, b, flagged, overBudget, policy }) {
  if (typeof flagged !== 'boolean' || typeof overBudget !== 'boolean') {
    unavailable('Screening and budget checks must finish before routing');
  }
  if (overBudget && policy === 'block') return [];
  if (overBudget && policy !== 'escalate') unavailable('Over-budget policy is missing');
  const amount = kobo(total);
  const lower = kobo(a);
  const upper = kobo(b);
  if (lower >= upper) unavailable('Threshold A must be below threshold B');

  const levels = [1];
  if (amount > lower || flagged) levels.push(2);
  if (amount > upper || overBudget) levels.push(3);
  return levels;
}

async function configuredLevels(db, total, flagged, overBudget) {
  // Keep kobo amounts as text until claimLevels converts them to BigInt.
  const settings = await db.query(
    `SELECT key, value #>> '{}' AS value FROM settings
     WHERE key IN ('approval_threshold_a_kobo', 'approval_threshold_b_kobo', 'over_budget_policy')
     FOR SHARE`,
  );
  const values = Object.fromEntries(settings.rows.map(({ key, value }) => [key, value]));
  return claimLevels({
    total,
    a: values.approval_threshold_a_kobo,
    b: values.approval_threshold_b_kobo,
    flagged,
    overBudget,
    policy: values.over_budget_policy,
  });
}

function identical(left, right) {
  return left.length === right.length && left.every((value, i) => value === right[i]);
}

// Hold the parent lock first. Lock closed flags too, so none can be reopened
// while the approval is checking its route or posting the journal.
export async function openFlagIds(db, kind, id) {
  const column = kind === 'claim' ? 'claim_id' : 'bill_id';
  const { rows } = await db.query(
    `SELECT id, status FROM anomaly_flags WHERE ${column} = $1 ORDER BY id FOR SHARE`,
    [id],
  );
  return rows.filter((flag) => flag.status === 'open').map((flag) => flag.id);
}

// The caller holds the claim and step locks. Check both the original route
// and today's policy, including routes that legitimately skip level 2.
export async function verifyClaimRoute(db, id, record, steps, flagIds, readOverBudget, final) {
  const { rows } = await db.query(
    `SELECT r.*, u.line_manager_id FROM claim_approval_routes r
     JOIN users u ON u.id = $3
     WHERE r.claim_id = $1 AND r.round = $2 FOR SHARE OF u`,
    [id, record.round, record.owner_id],
  );
  const route = rows[0];
  if (
    !route ||
    route.total_kobo !== record.total_kobo ||
    route.manager_id !== route.line_manager_id ||
    route.manager_id !== steps[0].approver_id ||
    !identical(route.flag_ids, flagIds) ||
    !identical(
      route.levels,
      steps.map((step) => step.level),
    )
  ) {
    unavailable('The saved approval route is missing or stale. Return and resubmit the claim');
  }
  const expected = await configuredLevels(
    db,
    record.total_kobo,
    flagIds.length > 0,
    route.over_budget,
  );
  if (!identical(expected, route.levels)) {
    unavailable('Approval policy changed. Resubmit the claim');
  }

  // Earlier steps may use the submission result until the budgets module is wired.
  // Final posting must have a fresh, server-side budget result on this connection.
  if (final && !readOverBudget) {
    throw new AppError(503, 'BUDGET_UNAVAILABLE', 'Final approval requires a budget check');
  }
  if (readOverBudget && (await readOverBudget(db, id)) !== route.over_budget) {
    unavailable('Budget result changed or is unavailable. Recheck the claim');
  }
}

// Internal submission hook. The caller supplies completed server-side checks
// and the same transaction that saved the claim, its lines and any flags.
export async function routeClaim(db, claimId, { screening, overBudget } = {}) {
  const { rows } = await db.query(
    `SELECT c.total_kobo, c.round, c.status, c.current_level, c.created_by, u.line_manager_id
     FROM expense_claims c JOIN users u ON u.id = c.claimant_id
     WHERE c.id = $1 FOR UPDATE OF c FOR SHARE OF u`,
    [claimId],
  );
  const claim = rows[0];
  if (!claim || claim.status !== 'awaiting_approval' || claim.current_level !== null) {
    unavailable('Claim is not awaiting a new route');
  }

  const flagIds = await openFlagIds(db, 'claim', claimId);
  const flagged = flagIds.length > 0;
  if (screening !== (flagged ? 'flagged' : 'clear')) {
    unavailable('Screening result is missing or inconsistent with saved flags');
  }

  const levels = await configuredLevels(db, claim.total_kobo, flagged, overBudget);
  if (!levels.length) {
    await db.query("UPDATE expense_claims SET status = 'blocked' WHERE id = $1", [claimId]);
    return { status: 'blocked', levels };
  }

  const manager = await db.query(
    "SELECT id FROM users WHERE id = $1 AND is_active AND role = 'line_manager' FOR SHARE",
    [claim.line_manager_id],
  );
  if (!manager.rowCount || claim.line_manager_id === claim.created_by) {
    unavailable('An independent active line manager is required');
  }

  const prior = await db.query(
    `SELECT id FROM approval_steps WHERE claim_id = $1 AND
       (round >= $2 OR (decision = 'approved' AND level <> 1 AND approver_id = $3))`,
    [claimId, claim.round, claim.line_manager_id],
  );
  if (prior.rowCount) unavailable('A fresh round and an eligible manager are required');

  await db.query(
    `INSERT INTO claim_approval_routes
       (claim_id, round, total_kobo, manager_id, over_budget, flag_ids, levels)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [claimId, claim.round, claim.total_kobo, claim.line_manager_id, overBudget, flagIds, levels],
  );

  for (const level of levels) {
    await db.query(
      `INSERT INTO approval_steps (claim_id, round, level, required_role, approver_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [claimId, claim.round, level, roleAtLevel[level], level === 1 ? claim.line_manager_id : null],
    );
  }
  await db.query('UPDATE expense_claims SET current_level = 1 WHERE id = $1', [claimId]);
  return { status: 'awaiting_approval', levels };
}
