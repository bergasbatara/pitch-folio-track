import { expect, it } from 'vitest';
import type { JournalEntry } from '@/features/journals/types';
import { cashLedger } from './ledger';
import { EMPTY_BALANCE, getCashFlowValues } from '@/features/financial-statements/lib/statementValues';

function journal(id: string, debit: string, credit: string, amount: number): JournalEntry {
  const date = '2026-12-' + id;
  return { id, date, createdAt: date, updatedAt: date, status: 'posted',
    lines: [debit, credit].map((accountId, i) => ({
      id: String(i), accountId, debit: i ? 0 : amount, credit: i ? amount : 0,
      account: { id: accountId, code: accountId, name: accountId },
    })),
  };
}

it('keeps running balances through transfers and excludes future and draft entries', () => {
  const entries: JournalEntry[] = [
    journal('03', 'expense', 'cash', 25), journal('01', 'bank', 'capital', 100),
    journal('02', 'cash', 'bank', 60), journal('05', 'cash', 'income', 500),
    { ...journal('04', 'cash', 'income', 90), status: 'draft' },
  ];
  const accounts = new Set(['bank', 'cash']);
  const all = cashLedger(entries, accounts, '', '2026-12-04');
  expect(all.rows.map(r => r.running)).toEqual([75, 100, 100]);
  expect(all.rows[1]).toMatchObject({ transfer: true, amount: 60, net: 0 });
  expect(cashLedger(entries, accounts, 'cash', '2026-12-04').running).toBe(35);
  expect(cashLedger(entries, accounts, 'bank', '2026-12-04').running).toBe(40);
});

it('classifies owner cash contributions as financing', () => {
  const values = getCashFlowValues({ totals: { revenue: 150, expense: 80, netProfit: 70, capitalCash: 1000 }, accounts: [] },
    EMPTY_BALANCE, { ...EMPTY_BALANCE, cash: 1070, equityCapital: 1000 });
  expect(values.netFinancing).toBe(1000);
  expect(values.netOperatingCashFlow).toBe(70);
  expect(values.netFinancing + values.netOperatingCashFlow).toBe(values.cashChange);
});
