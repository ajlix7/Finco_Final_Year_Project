import { claimLevels } from '../src/modules/approvals/index.js';

// Illustrative kobo values for boundary tests only (TBD-01).
const sample = {
  total: '99',
  a: '100',
  b: '200',
  flagged: false,
  overBudget: false,
  policy: 'escalate',
};

describe('TC-4.3-03 routing', () => {
  it.each([
    ['below A', {}, [1]],
    ['at A (provisional)', { total: '100' }, [1]],
    ['above A', { total: '101' }, [1, 2]],
    ['at B (provisional)', { total: '200' }, [1, 2]],
    ['above B', { total: '201' }, [1, 2, 3]],
    ['flagged below A', { flagged: true }, [1, 2]],
    ['over budget below A', { overBudget: true }, [1, 3]],
    ['flagged and over budget', { overBudget: true, flagged: true }, [1, 2, 3]],
    ['blocked even when flagged', { overBudget: true, flagged: true, policy: 'block' }, []],
  ])('%s', (_name, changes, expected) => {
    expect(claimLevels({ ...sample, ...changes })).toEqual(expected);
  });

  it('does not silently skip a missing prerequisite', () => {
    for (const changes of [
      { a: undefined },
      { b: '99' },
      { overBudget: undefined },
      { flagged: undefined },
      { overBudget: true, policy: undefined },
    ]) {
      expect(() => claimLevels({ ...sample, ...changes })).toThrow();
    }
  });
});
