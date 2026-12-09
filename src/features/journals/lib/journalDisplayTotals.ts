import type { JournalEntry } from '../types';

export function getDisplayTotals(entry: JournalEntry) {
  return entry.lines.reduce(
    (totals, line) => {
      totals.totalDebit += line.debit;
      totals.totalCredit += line.credit;
      return totals;
    },
    { totalDebit: 0, totalCredit: 0 },
  );
}

export function getDisplayTotalsForEntries(entries: JournalEntry[]) {
  return entries.reduce(
    (totals, entry) => {
      const { totalDebit, totalCredit } = getDisplayTotals(entry);
      totals.totalDebit += totalDebit;
      totals.totalCredit += totalCredit;
      return totals;
    },
    { totalDebit: 0, totalCredit: 0 },
  );
}
