// The SRS 5.5 permission matrix, written as code. requirePermission() checks
// a user's role against this map on every request (NFR-05). Record-level
// rules (own claims only, current approval level only, no self-approval)
// live in each module's service code and in the database.

export const ROLES = Object.freeze([
  'claimant',
  'line_manager',
  'general_manager',
  'chief_executive',
  'bookkeeper',
  'administrator',
  'verifier',
]);

const APPROVERS = ['line_manager', 'general_manager', 'chief_executive'];
const STAFF = ROLES.filter((role) => role !== 'verifier');

export const PERMISSIONS = Object.freeze({
  // Create users, assign roles and edit staff records; change roles.
  // Every change is written to the audit trail (FR-01, FR-11, FR-13).
  'users.manage': ['administrator'],

  // Submit claims and retire advances: any staff user, every role except verifier.
  'claims.submit': STAFF,

  // Approve, reject or return claims and bills, each at their own level (BR-03).
  'approvals.decide': APPROVERS,
  // Mark a claim under investigation; override a flag: the approver at the current level.
  'flags.override': APPROVERS,

  // Review flagged manual journals; close a period.
  'journals.reviewFlagged': ['general_manager'],
  'periods.close': ['general_manager'],

  // Set budgets and the over-budget policy.
  'budgets.manage': ['general_manager', 'chief_executive'],

  // Bookkeeper work.
  'accounts.manage': ['bookkeeper'],
  'journals.manual': ['bookkeeper'],
  'sales.manage': ['bookkeeper'], // customers, invoices, receipts
  'payables.manage': ['bookkeeper'], // suppliers, bills, payments
  'advances.issue': ['bookkeeper'],
  'reimbursements.pay': ['bookkeeper'],
  'bank.import': ['bookkeeper'],

  // View financial reports (the report list per role is TBD-05).
  'reports.view': ['bookkeeper', 'general_manager', 'chief_executive', 'verifier'],

  // Run the chain check; view the integrity report and override reasons.
  // Agreed with the scrum master: the GM and CEO may also run "Verify now".
  'audit.verify': ['verifier', 'general_manager', 'chief_executive'],

  // Agreed: verifiers can read claim and bill details (read-only).
  'records.readAll': ['verifier', 'bookkeeper', 'general_manager', 'chief_executive'],
});

export function can(role, permission) {
  const allowed = PERMISSIONS[permission];
  if (!allowed) throw new Error(`Unknown permission: ${permission}`);
  return allowed.includes(role);
}

export function permissionsFor(role) {
  return Object.keys(PERMISSIONS).filter((permission) => PERMISSIONS[permission].includes(role));
}
