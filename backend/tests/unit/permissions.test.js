import { PERMISSIONS, ROLES, can, permissionsFor } from '../../src/modules/identity/permissions.js';

// TC-4.1-01 (FR-01), partly: the permission map against every row of the
// SRS 5.5 matrix. Running each action through the API waits until each
// module exists. Report rights stay provisional until TBD-05.

const matrix = [
  // [SRS 5.5 action, permission key, roles allowed]
  ['Create users, assign roles, edit staff records', 'users.manage', ['administrator']],
  [
    'Submit claims and retire advances',
    'claims.submit',
    [
      'claimant',
      'line_manager',
      'general_manager',
      'chief_executive',
      'bookkeeper',
      'administrator',
    ],
  ],
  [
    'Approve, reject or return claims and bills',
    'approvals.decide',
    ['line_manager', 'general_manager', 'chief_executive'],
  ],
  [
    'Mark under investigation; override a flag',
    'flags.override',
    ['line_manager', 'general_manager', 'chief_executive'],
  ],
  ['Review flagged manual journals', 'journals.reviewFlagged', ['general_manager']],
  ['Close a period', 'periods.close', ['general_manager']],
  [
    'Set budgets and the over-budget policy',
    'budgets.manage',
    ['general_manager', 'chief_executive'],
  ],
  ['Set up the chart of accounts', 'accounts.manage', ['bookkeeper']],
  ['Enter manual journals', 'journals.manual', ['bookkeeper']],
  ['Manage customers, invoices and receipts', 'sales.manage', ['bookkeeper']],
  ['Manage suppliers, bills and payments', 'payables.manage', ['bookkeeper']],
  ['Issue advances', 'advances.issue', ['bookkeeper']],
  ['Pay reimbursements', 'reimbursements.pay', ['bookkeeper']],
  ['Import bank statements', 'bank.import', ['bookkeeper']],
  [
    'View financial reports (TBD-05)',
    'reports.view',
    ['bookkeeper', 'general_manager', 'chief_executive', 'verifier'],
  ],
  [
    'Run the chain check; integrity report (GM/CEO "Verify now" agreed)',
    'audit.verify',
    ['verifier', 'general_manager', 'chief_executive'],
  ],
];

describe('TC-4.1-01 permission map matches the SRS 5.5 matrix', () => {
  it.each(matrix)('%s', (_action, permission, allowed) => {
    for (const role of ROLES) {
      expect([role, can(role, permission)]).toEqual([role, allowed.includes(role)]);
    }
  });

  it('covers every matrix row (no permission left untested)', () => {
    const tested = new Set(matrix.map(([, permission]) => permission));
    const untested = Object.keys(PERMISSIONS).filter((p) => !tested.has(p));
    // records.readAll is the agreed read-only access, checked below.
    expect(untested).toEqual(['records.readAll']);
  });

  it('lists the seven SRS roles', () => {
    expect([...ROLES].sort()).toEqual(
      [
        'administrator',
        'bookkeeper',
        'chief_executive',
        'claimant',
        'general_manager',
        'line_manager',
        'verifier',
      ].sort(),
    );
  });
});

describe('separation of duties in the map', () => {
  const readOnly = new Set(['reports.view', 'audit.verify', 'records.readAll']);

  it('gives the verifier read-only permissions only (BR-09)', () => {
    expect(permissionsFor('verifier').every((p) => readOnly.has(p))).toBe(true);
    expect(can('verifier', 'claims.submit')).toBe(false);
  });

  it('lets the administrator manage access but never approve or post', () => {
    expect(permissionsFor('administrator')).toEqual(['users.manage', 'claims.submit']);
  });

  it('lets every role except verifier submit claims', () => {
    for (const role of ROLES) expect(can(role, 'claims.submit')).toBe(role !== 'verifier');
  });

  it('refuses an unknown permission name', () => {
    expect(() => can('bookkeeper', 'claims.delete')).toThrow(/Unknown permission/);
  });
});
