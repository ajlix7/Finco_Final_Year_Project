import { canonicalize } from '../../src/modules/audit/canonical.js';
import {
  GENESIS_HASH,
  HASH_VERSION,
  findFirstBroken,
  hashEntry,
} from '../../src/modules/audit/chain.js';

// TC-4.6-01 (FR-13), unit level: the canonical format and the entry hash.

describe('canonical JSON (the exact bytes that are hashed)', () => {
  it('sorts object keys at every level and adds no spaces', () => {
    expect(canonicalize({ b: 1, a: { d: 2, c: [3, { f: 4, e: 5 }] } })).toBe(
      '{"a":{"c":[3,{"e":5,"f":4}],"d":2},"b":1}',
    );
  });

  it('turns bigint into strings and dates into UTC ISO strings', () => {
    expect(canonicalize({ kobo: 123456789012345678n })).toBe('{"kobo":"123456789012345678"}');
    expect(canonicalize({ at: new Date('2027-02-10T09:30:00.123+01:00') })).toBe(
      '{"at":"2027-02-10T08:30:00.123Z"}',
    );
  });

  it('drops undefined object values and keeps null', () => {
    expect(canonicalize({ a: undefined, b: null })).toBe('{"b":null}');
  });

  it.each([[1.5], [Number.NaN], [Number.MAX_SAFE_INTEGER + 1], [Infinity]])(
    'refuses %p (money must be whole kobo)',
    (bad) => {
      expect(() => canonicalize({ amount: bad })).toThrow(/whole numbers/);
    },
  );

  it('refuses functions and symbols', () => {
    expect(() => canonicalize({ f: () => 1 })).toThrow(TypeError);
  });
});

describe('entry hash', () => {
  const entry = {
    seqNo: 7,
    occurredAt: new Date('2027-02-10T08:30:00.123Z'),
    actorId: 3,
    action: 'user.role_changed',
    recordType: 'users',
    recordId: 12,
    oldValues: { role: 'claimant' },
    newValues: { role: 'bookkeeper' },
    reason: null,
    prevHash: 'a'.repeat(64),
  };

  it('is a 64-character SHA-256 hex digest and is repeatable', () => {
    expect(hashEntry(entry)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashEntry({ ...entry })).toBe(hashEntry(entry));
  });

  it('treats ids given as numbers or strings the same (pg returns bigint as text)', () => {
    expect(hashEntry({ ...entry, seqNo: '7', actorId: '3', recordId: '12' })).toBe(
      hashEntry(entry),
    );
  });

  it.each([
    ['seqNo', 8],
    ['occurredAt', new Date('2027-02-10T08:30:00.124Z')],
    ['actorId', 4],
    ['action', 'user.created'],
    ['recordType', 'suppliers'],
    ['recordId', 13],
    ['oldValues', { role: 'verifier' }],
    ['newValues', { role: 'claimant' }],
    ['reason', 'typo'],
    ['prevHash', 'b'.repeat(64)],
  ])('changes when %s changes', (field, value) => {
    expect(hashEntry({ ...entry, [field]: value })).not.toBe(hashEntry(entry));
  });

  it('uses a versioned format and a 64-zero genesis hash', () => {
    expect(HASH_VERSION).toBe('finco-audit-v1');
    expect(GENESIS_HASH).toBe('0'.repeat(64));
  });
});

describe('findFirstBroken (link and hash check over a run of rows)', () => {
  function chain(n) {
    const rows = [];
    let prev = GENESIS_HASH;
    for (let i = 1; i <= n; i += 1) {
      const row = {
        seq_no: String(i),
        occurred_at: new Date(Date.UTC(2027, 1, 10, 8, i)),
        actor_id: '1',
        action: 'test.action',
        record_type: 'test',
        record_id: String(i),
        old_values: null,
        new_values: { n: i },
        reason: null,
        prev_hash: prev,
      };
      row.hash = hashEntry({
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
      });
      prev = row.hash;
      rows.push(row);
    }
    return rows;
  }

  it('passes an intact chain', () => {
    expect(findFirstBroken(chain(5))).toBeNull();
  });

  it('locates an edited entry', () => {
    const rows = chain(5);
    rows[2] = { ...rows[2], new_values: { n: 999 } };
    expect(findFirstBroken(rows)).toBe(3);
  });

  it('locates a deletion at the entry after the deleted one', () => {
    const rows = chain(5);
    rows.splice(2, 1);
    expect(findFirstBroken(rows)).toBe(3);
  });

  it('detects reordering', () => {
    const rows = chain(5);
    [rows[1], rows[2]] = [rows[2], rows[1]];
    expect(findFirstBroken(rows)).toBe(2);
  });

  it('detects an inserted entry', () => {
    const rows = chain(5);
    rows.splice(2, 0, { ...rows[2], record_id: 'fake' });
    expect(findFirstBroken(rows)).toBe(3);
  });
});
