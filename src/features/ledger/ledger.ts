import type { JournalEntry } from '@/features/journals/types';

type Account = { id: string; code: string; name: string };
export const splitBalance = (net: number) => ({ debit: Math.max(0, net), credit: Math.max(0, -net) });

export function buildLedger(accounts: Account[], entries: JournalEntry[], from: string, to: string) {
  const init = (account: Account) => ({
    account, opening: 0, debit: 0, credit: 0, closing: 0,
    lines: [] as { entry: JournalEntry; id: string; memo?: string; debit: number; credit: number; balance: number }[],
  });
  const rows = new Map(accounts.map(account => [account.id, init(account)]));
  const posted = entries.filter(e => e.status === 'posted' && e.date.slice(0,10) <= to)
    .sort((a,b) => a.date.slice(0,10).localeCompare(b.date.slice(0,10)) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  for (const entry of posted) {
    for (const line of entry.lines) {
      const row = rows.get(line.accountId) ?? init(line.account);
      rows.set(line.accountId, row);
      row.closing += line.debit - line.credit;
      if (entry.date.slice(0,10) < from) row.opening = row.closing;
      else {
        row.debit += line.debit;
        row.credit += line.credit;
        row.lines.push({ entry, id: line.id, memo: line.memo, debit: line.debit, credit: line.credit, balance: row.closing });
      }
    }
  }
  const sorted = [...rows.values()].sort((a,b) => a.account.code.localeCompare(b.account.code));
  const total = sorted.reduce((sum, row) => {
    const open = splitBalance(row.opening);
    const close = splitBalance(row.closing);
    return [open.debit, open.credit, row.debit, row.credit, close.debit, close.credit].map((v,i) => sum[i]+v);
  }, [0,0,0,0,0,0]);
  return { rows: sorted, total, balanced: total[0] === total[1] && total[2] === total[3] && total[4] === total[5] };
}
