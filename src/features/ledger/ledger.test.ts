import { expect, it } from 'vitest';
import type { JournalEntry } from '@/features/journals/types';
import { buildLedger, splitBalance } from './ledger';

function entry(date: string, value: number): JournalEntry {
  return { id: date, date, createdAt: date, updatedAt: date, status: 'posted',
    lines: ['1001', '3001'].map((code, i) => ({
      id: code, accountId: code, account: { id: code, code, name: code },
      debit: Math.max(0, i ? -value : value), credit: Math.max(0, i ? value : -value),
    })),
  };
}
it('carries forward opening balances, sorts reversals and excludes drafts and future activity', () => {
  const result = buildLedger([], [
    entry('2025-03-31', -80), entry('2025-02-28', 100), entry('2025-03-01', 20),
    { ...entry('2025-03-02', 400), status: 'draft' }, entry('2025-04-01', 900),
  ], '2025-03-01', '2025-03-31');
  expect(result.total).toEqual([100,100,100,100,40,40]);
  expect(result.rows[0].lines.map(l => l.balance)).toEqual([120,40]);
  expect(splitBalance(result.rows[1].closing)).toEqual({ debit: 0, credit: 40 });
  expect(result.balanced).toBe(true);
});
it('flags unbalanced posted data without inventing an offset', () => {
  const bad = entry('2025-03-01', 50);
  bad.lines.pop();
  expect(buildLedger([], [bad], '2025-03-01', '2025-03-31').balanced).toBe(false);
});
