import type { JournalEntry } from '@/features/journals/types';

export function cashLedger(entries: JournalEntry[], ids: Set<string>, selected: string, through: string) {
  const balances = new Map<string, number>();
  let running = 0;
  const rows = entries.filter(entry => entry.status === 'posted' && entry.date.slice(0, 10) <= through)
    .sort((a, b) => a.date.slice(0, 10).localeCompare(b.date.slice(0, 10)) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    .flatMap(entry => {
      const cash = entry.lines.filter(line => ids.has(line.accountId));
      for (const line of cash) {
        balances.set(line.accountId, (balances.get(line.accountId) ?? 0) + line.debit - line.credit);
      }
      const visible = selected ? cash.filter(line => line.accountId === selected) : cash;
      if (!visible.length) return [];
      const net = visible.reduce((sum, line) => sum + line.debit - line.credit, 0);
      running += net;
      const transfer = cash.length > 1 && cash.reduce((sum, line) => sum + line.debit - line.credit, 0) === 0;
      const amount = transfer ? cash.reduce((sum, line) => sum + line.debit, 0) : Math.abs(net);
      const side = (key: 'credit' | 'debit') => entry.lines.filter(line => line[key] > 0).map(line => line.account.name).join(', ');
      return [{ entry, net, amount, transfer, running, route: side('credit') + ' → ' + side('debit') }];
    });
  return { balances, rows: rows.reverse(), running };
}
