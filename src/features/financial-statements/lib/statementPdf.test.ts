import { expect, it } from 'vitest';
import { createCompleteStatementPdf, createEquityPdf } from './statementPdf';
import { EMPTY_BALANCE, getEquityValues } from './statementValues';

const dates = {
  current: { start: new Date(2024, 0, 1), end: new Date(2024, 11, 31) },
  previous: { start: new Date(2023, 0, 1), end: new Date(2023, 11, 31) },
};
const opening = { asOf: '2023-12-31', categories: EMPTY_BALANCE };
const report = {
  accounts: [{ id: 'purchases', code: '5001', name: 'Pembelian', type: 'expense', net: 1_000_000 }],
  totals: { revenue: 500_000, expense: 1_000_000, netProfit: -500_000 },
};
const closing = {
  asOf: '2024-12-31',
  openingBalanceSuspense: 10_000_000,
  categories: {
    ...EMPTY_BALANCE, cash: 500_000, totalAssets: 500_000, totalLiabilities: 1_000_000,
    equityCapital: 10_000_000, retainedEarnings: -500_000, totalEquity: 9_500_000,
  },
};
const previous = {
  report: { accounts: [], totals: { revenue: 0, expense: 0, netProfit: 0 } },
  opening: { ...opening, asOf: '2022-12-31' },
  closing: opening,
};

it('includes all statements, account-derived notes, the two report dates, and the applicable HPP schedule', () => {
  const doc = createCompleteStatementPdf('Perusahaan Uji', dates, { current: { report, opening, closing }, previous });
  const pdf = doc.output();

  expect(doc.getNumberOfPages()).toBe(6);
  for (const text of [
    'Perusahaan Uji', 'Neraca', '31 Des 2024', '31 Des 2023', '10.500.000', 'Selisih Neraca',
    'Laporan Laba Rugi', 'Laporan Arus Kas', 'Laporan Perubahan Ekuitas',
    'Catatan atas Laporan Keuangan', 'Lampiran Harga Pokok Penjualan', 'Halaman 6 dari 6',
  ]) {
    expect(pdf).toContain(text);
  }

  const noInventory = createCompleteStatementPdf('Perusahaan Uji', dates, { current: previous, previous });
  expect(noInventory.getNumberOfPages()).toBe(5);
  expect(noInventory.output()).not.toContain('Lampiran Harga Pokok Penjualan');
});

it('shows the opening balance, loss, capital movement, and closing balance in the individual equity PDF', () => {
  const currentEquity = getEquityValues(report, opening.categories, closing.categories);
  const previousEquity = getEquityValues(previous.report, EMPTY_BALANCE, EMPTY_BALANCE);
  expect(currentEquity).toMatchObject({
    beginningEquity: 0, netIncome: -500_000, additionalCapital: 10_000_000, withdrawals: 0, endingEquity: 9_500_000,
  });
  const pdf = createEquityPdf('Perusahaan Uji', dates, currentEquity, previousEquity).output();
  for (const text of ['Ekuitas Awal', '500.000', 'Setoran Modal Neto', '10.000.000', 'Penarikan Modal Neto', 'Ekuitas Akhir', '9.500.000']) {
    expect(pdf).toContain(text);
  }
});

it('paginates long account lists and numbers each continuation page', () => {
  const manyAccounts = Array.from({ length: 55 }, (_, index) => ({
    id: String(index), code: String(index), name: `Rincian beban usaha ${index}`, type: 'expense', net: 10_000,
  }));
  const doc = createCompleteStatementPdf('Perusahaan Uji', dates, {
    current: { report: { ...report, accounts: manyAccounts }, opening, closing },
    previous,
  });
  expect(doc.getNumberOfPages()).toBeGreaterThan(5);
  expect(doc.output()).toContain('Rincian beban usaha 54');
  expect(doc.output()).toContain(`Halaman ${doc.getNumberOfPages()} dari ${doc.getNumberOfPages()}`);
});
