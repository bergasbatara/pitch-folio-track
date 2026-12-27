import type { JournalEntry } from '@/features/journals/types';
import { buildLedger } from '@/features/ledger/ledger';
import type { StatementPeriodData } from './statementPdf';
import { getBalanceCheck, getCashFlowValues, getCogsValues, getEquityValues, type StatementAccount } from './statementValues';

export type Range = { from: string; to: string };
export type Snapshot = StatementPeriodData & { closing: { accounts: StatementAccount[] } };
export const policy = 'Persediaan menggunakan rata-rata tertimbang bergerak. Aset tetap selain tanah disusutkan dengan metode garis lurus. Hanya jurnal terposting yang dilaporkan.';

export function reconcile({report, opening, closing}: Snapshot, entries: JournalEntry[], range: Range) {
  const begin = opening.categories, end = closing.categories;
  const { revenue, expense, netProfit, netCash } = report.totals;
  const cash = getCashFlowValues(report, begin, end);
  const equity = getEquityValues(report, begin, end);
  const cost = getCogsValues(report, begin, end);
  const {rows, total} = buildLedger(closing.accounts, entries, range.from, range.to);
  const accounts = new Map(closing.accounts.map(a => [a.id, a]));
  let income = 0, expenses = 0, equityPostings = 0;
  for (const row of rows) {
    const a = accounts.get(row.account.id);
    if (a?.type === 'revenue') income += row.credit - row.debit;
    if (a?.type === 'expense') expenses += row.debit - row.credit;
    if (a?.type === 'equity' && a.code !== '3999') equityPostings += row.credit - row.debit;
  }
  const checks = {
    'Pendapatan terhadap buku besar': revenue - income,
    'Beban termasuk HPP terhadap buku besar': expense - expenses,
    'Laba bersih terhadap pendapatan dikurangi beban': netProfit - (income - expenses),
    'Aset dikurangi liabilitas dan ekuitas': getBalanceCheck(end).difference,
    'Saldo sementara 3999': closing.openingBalanceSuspense ?? 0,
    'Kas neraca terhadap arus kas': cash.cashDifference,
    'Perubahan kas terhadap jurnal kas dan bank': cash.cashChange - (netCash ?? NaN),
    'Perubahan ekuitas di luar transaksi ekuitas terhadap laba': end.totalEquity - begin.totalEquity - equityPostings - netProfit,
    'Mutasi persediaan terhadap HPP': cost.inventoryDifference,
    'Debit dikurangi kredit awal': total[0] - total[1],
    'Debit dikurangi kredit periode': total[2] - total[3],
    'Debit dikurangi kredit akhir': total[4] - total[5],
  };
  const statements = {
    'Rekonsiliasi': checks,
    'Laba rugi': { Penjualan: cost.totalRevenue, HPP: cost.cogs, 'Laba kotor': cost.grossProfit, 'Pendapatan lain': revenue - cost.totalRevenue, 'Beban selain HPP': expense - cost.cogs, 'Laba bersih': netProfit },
    'Neraca': {
      'Kas dan bank': end.cash, Piutang: end.receivable, Persediaan: end.inventory,
      'Biaya dibayar di muka': end.prepaid, 'Pajak dibayar di muka': end.prepaidTax,
      'Aset lancar lainnya': end.otherCurrentAssets, 'Aset tetap neto': end.fixedAssetsNet,
      'Total aset': end.totalAssets, 'Liabilitas lancar': end.totalCurrentLiabilities,
      'Liabilitas jangka panjang': end.totalLongTermLiabilities, 'Total liabilitas': end.totalLiabilities,
      Modal: end.equityCapital, 'Saldo laba': end.retainedEarnings, 'Total ekuitas': end.totalEquity,
    },
    'Arus kas': {
      'Kas awal': cash.beginningBalance, 'Pencatatan saldo awal': cash.openingCash,
      'Laba bersih': cash.netIncome, Penyusutan: cash.depreciation, 'Perubahan modal kerja': cash.workingCapitalEffect,
      Operasi: cash.netOperatingCashFlow, Investasi: cash.netInvesting, Pendanaan: cash.netFinancing,
      'Kas akhir menurut arus kas': cash.calculatedCash, 'Kas akhir di neraca': end.cash,
    },
    'Perubahan ekuitas': {
      'Ekuitas awal': equity.beginningEquity, 'Transaksi ekuitas langsung': equityPostings,
      'Laba bersih': equity.netIncome, 'Ekuitas akhir': equity.endingEquity,
    },
    HPP: {
      'Persediaan awal': cost.beginningInventory, 'Pencatatan saldo awal': cost.openingInventory,
      'Pembelian neto': cost.purchasedValue, 'Penyesuaian stok': cost.adjustments, 'Persediaan akhir': cost.endingInventory,
      'HPP menurut mutasi': cost.impliedCogs, 'HPP jurnal': cost.reportedCogs,
    },
    'Neraca saldo': {
      'Debit awal': total[0], 'Kredit awal': total[1], 'Debit periode': total[2], 'Kredit periode': total[3],
      'Debit akhir': total[4], 'Kredit akhir': total[5],
    },
  };
  return { statements, rows, issues: Object.values(checks).filter(v => v !== 0).length };
}
