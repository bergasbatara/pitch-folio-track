import { jsPDF } from 'jspdf';
import { formatReportDate, formatReportRange } from './reportPeriods';
import {
  getBalanceCheck, getCashFlowValues, getCogsValues, getEquityValues,
  type BalanceSnapshot, type StatementReport,
} from './statementValues';

type DateRange = Parameters<typeof formatReportRange>[0];
type ComparativeDates = { current: DateRange; previous: DateRange };

export type StatementPeriodData = {
  report: StatementReport;
  opening: BalanceSnapshot;
  closing: BalanceSnapshot;
};

type ComparativeData = { current: StatementPeriodData; previous: StatementPeriodData };

type Row = {
  label: string;
  current?: number;
  previous?: number;
  note?: string;
  kind?: 'heading' | 'total';
};

const amount = new Intl.NumberFormat('id-ID');
const formatAmount = (value?: number) => value === undefined
  ? '-' : value < 0 ? `(${amount.format(-value)})` : amount.format(value === 0 ? 0 : value);
const dateRangeLabel = (range: DateRange) => formatReportRange(range).replace(' – ', ' - ');

function writeSection(
  doc: jsPDF, company: string, title: string, dates: ComparativeDates, rows: Row[], asOf = false,
) {
  const left = 16;
  const right = 194;
  const currentColumn = 152;
  const noteColumn = 110;
  const hasNotes = rows.some((row) => row.note);
  let y: number;

  const header = () => {
    doc.setTextColor(25, 48, 78);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    const companyLines: string[] = doc.splitTextToSize(company, right - left);
    doc.text(companyLines, left, 19);
    y = 19 + companyLines.length * 5 + 4;

    doc.setFontSize(16);
    doc.text(title, left, y);
    y += 7;
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text('Dalam Rupiah. Angka dalam kurung bernilai negatif.', left, y);
    y += 5;
    doc.setFillColor(25, 48, 78);
    doc.rect(left, y, right - left, 14, 'F');
    doc.setTextColor(255);
    doc.setFont('helvetica', 'bold');
    doc.text('Pos', left + 3, y + 8);
    if (hasNotes) doc.text('Catatan', noteColumn, y + 8, { align: 'right' });
    const columns = [
      { name: 'Periode laporan', range: dates.current, x: currentColumn },
      { name: 'Pembanding', range: dates.previous, x: right - 3 },
    ];
    for (const { name, range, x } of columns) {
      doc.text(name, x, y + 5, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      const label = asOf ? formatReportDate(range.end) : dateRangeLabel(range);
      doc.text(label, x, y + 10, { align: 'right' });
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
    }
    y += 14;
  };
  header();

  for (const row of rows) {
    const emphasized = row.kind !== undefined;
    doc.setFontSize(9);
    doc.setFont('helvetica', emphasized ? 'bold' : 'normal');
    const lines: string[] = doc.splitTextToSize(row.label, row.note ? 76 : 86);
    const height = Math.max(7, lines.length * 4 + 3);
    // Keep section labels with the first row beneath them.
    if (y + height + (row.kind === 'heading' ? 7 : 0) > 271) {
      doc.addPage();
      header();
      doc.setFont('helvetica', emphasized ? 'bold' : 'normal');
    }
    if (emphasized) {
      doc.setFillColor(row.kind === 'total' ? 229 : 242, row.kind === 'total' ? 239 : 246, 252);
      doc.rect(left, y, right - left, height, 'F');
    }
    doc.setTextColor(25, 48, 78);
    doc.text(lines, left + 3, y + 4.8);
    if (row.note) doc.text(row.note, noteColumn, y + 4.8, { align: 'right' });
    if (row.kind !== 'heading') {
      doc.text(formatAmount(row.current), currentColumn, y + 4.8, { align: 'right' });
      doc.text(formatAmount(row.previous), right - 3, y + 4.8, { align: 'right' });
    }
    y += height;
  }
}

function pageNumbers(doc: jsPDF) {
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(80);
    doc.text(`Halaman ${page} dari ${pages}`, 194, 285, { align: 'right' });
  }
}

type EquityValues = ReturnType<typeof getEquityValues>;
function equityRows(current: EquityValues, previous: EquityValues): Row[] {
  const row = (label: string, key: keyof EquityValues, kind?: Row['kind']): Row => ({
    label, current: current[key], previous: previous[key], kind,
  });
  return [
    row('Ekuitas Awal', 'beginningEquity', 'total'),
    row('Laba (Rugi) Bersih', 'netIncome'),
    row('Setoran Modal Neto', 'additionalCapital'),
    { label: 'Penarikan Modal Neto', current: -current.withdrawals, previous: -previous.withdrawals },
    ...(current.otherMovement || previous.otherMovement ? [row('Perubahan Ekuitas Lainnya', 'otherMovement')] : []),
    row('Ekuitas Akhir', 'endingEquity', 'total'),
  ];
}

export function createEquityPdf(company: string, dates: ComparativeDates, current: EquityValues, previous: EquityValues) {
  const doc = new jsPDF('p', 'mm', 'a4');
  writeSection(doc, company, 'Laporan Perubahan Ekuitas', dates, equityRows(current, previous));
  pageNumbers(doc);
  return doc;
}

export function createCompleteStatementPdf(company: string, dates: ComparativeDates, data: ComparativeData) {
  const doc = new jsPDF('p', 'mm', 'a4');
  const { current, previous } = data;
  const balances = (key: keyof BalanceSnapshot['categories']) =>
    [current.closing.categories[key], previous.closing.categories[key]] as const;
  const cogs = getCogsValues(current.report, current.opening.categories, current.closing.categories);
  const previousCogs = getCogsValues(previous.report, previous.opening.categories, previous.closing.categories);
  const includeCogs = [cogs, previousCogs].some((value) =>
    value.beginningInventory || value.endingInventory || value.purchasedValue || value.reportedCogs);
  const balanceRow = (label: string, key: keyof BalanceSnapshot['categories'], note?: string, kind?: Row['kind']): Row => {
    const [current, previous] = balances(key);
    return { label, current, previous, note, kind };
  };

  const currentCheck = getBalanceCheck(current.closing.categories);
  const previousCheck = getBalanceCheck(previous.closing.categories);
  const currentSuspense = current.closing.openingBalanceSuspense ?? 0;
  const previousSuspense = previous.closing.openingBalanceSuspense ?? 0;
  writeSection(doc, company, 'Neraca', dates, [
    { label: 'Aset Lancar', kind: 'heading' },
    balanceRow('Kas dan Setara Kas', 'cash', '1'),
    balanceRow('Piutang Usaha', 'receivable', '1'),
    balanceRow('Persediaan', 'inventory', '1'),
    balanceRow('Biaya Dibayar Dimuka', 'prepaid', '1'),
    balanceRow('Pajak Dibayar Dimuka', 'prepaidTax', '1'),
    balanceRow('Aset Lancar Lainnya', 'otherCurrentAssets', '1'),
    balanceRow('Total Aset Lancar', 'totalCurrentAssets', undefined, 'total'),
    balanceRow('Nilai Buku Aset Tetap', 'fixedAssetsNet', '2'),
    balanceRow('Total Aset', 'totalAssets', undefined, 'total'),
    { label: 'Liabilitas dan Ekuitas', kind: 'heading' },
    balanceRow('Liabilitas Jangka Pendek', 'totalCurrentLiabilities', '3'),
    balanceRow('Liabilitas Jangka Panjang', 'totalLongTermLiabilities', '3'),
    balanceRow('Total Liabilitas', 'totalLiabilities', undefined, 'total'),
    balanceRow('Modal Pemilik', 'equityCapital', '4'),
    balanceRow('Saldo Laba', 'retainedEarnings', '4'),
    balanceRow('Total Ekuitas', 'totalEquity', undefined, 'total'),
    { label: 'Total Liabilitas dan Ekuitas', current: currentCheck.totalLiabilitiesAndEquity, previous: previousCheck.totalLiabilitiesAndEquity, kind: 'total' },
    ...(currentCheck.difference || previousCheck.difference ? [{
      label: 'Selisih Neraca', current: currentCheck.difference, previous: previousCheck.difference, note: '4', kind: 'total' as const,
    }] : []),
  ], true);

  const reportRows = (type: string) => {
    const currentAccounts = new Map(current.report.accounts.filter((account) => account.type === type).map((account) => [account.id, account]));
    const previousAccounts = new Map(previous.report.accounts.filter((account) => account.type === type).map((account) => [account.id, account]));
    return [...new Set([...currentAccounts.keys(), ...previousAccounts.keys()])].map((id): Row => ({
      label: (currentAccounts.get(id) ?? previousAccounts.get(id))!.name,
      current: currentAccounts.get(id)?.net ?? 0,
      previous: previousAccounts.get(id)?.net ?? 0,
    })).filter((row) => row.current || row.previous);
  };
  const totalRow = (label: string, key: keyof StatementReport['totals'], note?: string): Row => ({
    label, current: current.report.totals[key], previous: previous.report.totals[key], note, kind: 'total',
  });
  doc.addPage();
  writeSection(doc, company, 'Laporan Laba Rugi', dates, [
    { label: 'Pendapatan', kind: 'heading' },
    ...reportRows('revenue'),
    totalRow('Total Pendapatan', 'revenue', '5'),
    { label: 'Beban', kind: 'heading' },
    ...reportRows('expense'),
    totalRow('Total Beban', 'expense', '5'),
    totalRow('Laba (Rugi) Bersih', 'netProfit'),
  ]);

  const cash = getCashFlowValues(current.report, current.opening.categories, current.closing.categories);
  const previousCash = getCashFlowValues(previous.report, previous.opening.categories, previous.closing.categories);
  const cashRow = (label: string, key: keyof typeof cash, kind?: Row['kind']): Row =>
    ({ label, current: cash[key], previous: previousCash[key], kind });
  const cashReconciliation = cash.cashDifference;
  const previousCashReconciliation = previousCash.cashDifference;
  doc.addPage();
  writeSection(doc, company, 'Laporan Arus Kas', dates, [
    { label: 'Aktivitas Operasi', kind: 'heading' },
    cashRow('Laba (Rugi) Bersih', 'netIncome'),
    cashRow('Penyusutan', 'depreciation'),
    cashRow('Perubahan Modal Kerja', 'workingCapitalEffect'),
    cashRow('Arus Kas Bersih Operasi', 'netOperatingCashFlow', 'total'),
    { label: 'Aktivitas Investasi dan Pendanaan', kind: 'heading' },
    cashRow('Arus Kas Bersih Investasi', 'netInvesting'),
    cashRow('Setoran Modal Neto', 'capitalCash'),
    cashRow('Arus Kas Bersih Pendanaan', 'netFinancing'),
    ...(cashReconciliation || previousCashReconciliation ? [{
      label: 'Selisih Rekonsiliasi Arus Kas', current: cashReconciliation, previous: previousCashReconciliation, note: '6',
    }] : []),
    cashRow('Kas dari pencatatan saldo awal', 'openingCash'),
    cashRow('Perubahan Kas Bersih', 'cashChange', 'total'),
    cashRow('Kas Awal Periode', 'beginningBalance'),
    cashRow('Kas Akhir Periode', 'endingBalance', 'total'),
  ]);

  doc.addPage();
  writeSection(doc, company, 'Laporan Perubahan Ekuitas', dates, equityRows(
    getEquityValues(current.report, current.opening.categories, current.closing.categories),
    getEquityValues(previous.report, previous.opening.categories, previous.closing.categories),
  ));

  doc.addPage();
  writeSection(doc, company, 'Catatan atas Laporan Keuangan', dates, [
    { label: '1. Aset Lancar', kind: 'heading' },
    balanceRow('Kas dan Setara Kas', 'cash'),
    balanceRow('Piutang Usaha', 'receivable'),
    balanceRow('Persediaan', 'inventory'),
    balanceRow('Biaya Dibayar Dimuka', 'prepaid'),
    balanceRow('Pajak Dibayar Dimuka', 'prepaidTax'),
    balanceRow('Aset Lancar Lainnya', 'otherCurrentAssets'),
    { label: '2. Aset Tetap', kind: 'heading' },
    balanceRow('Harga Perolehan', 'fixedAssetsGross'),
    balanceRow('Akumulasi Penyusutan', 'accumulatedDepreciation'),
    balanceRow('Nilai Buku', 'fixedAssetsNet', undefined, 'total'),
    { label: '3. Liabilitas', kind: 'heading' },
    balanceRow('Utang Usaha', 'payables'),
    balanceRow('Utang Bank Jangka Pendek', 'bankDebtShort'),
    balanceRow('Liabilitas Jangka Pendek Lainnya', 'otherCurrentLiabilities'),
    balanceRow('Utang Bank Jangka Panjang', 'bankDebtLong'),
    balanceRow('Utang Pembiayaan', 'financingDebt'),
    { label: '4. Ekuitas dan Rekonsiliasi Neraca', kind: 'heading' },
    balanceRow('Modal Pemilik', 'equityCapital'),
    balanceRow('Saldo Laba', 'retainedEarnings'),
    ...(currentSuspense || previousSuspense ? [{
      label: 'Saldo Awal Sementara (3999), debit neto di luar ekuitas', current: currentSuspense, previous: previousSuspense,
    }] : []),
    { label: '5. Pendapatan dan Beban', kind: 'heading' },
    totalRow('Pendapatan Periode Berjalan', 'revenue'),
    totalRow('Beban Periode Berjalan', 'expense'),
    ...(cashReconciliation || previousCashReconciliation ? [
      { label: '6. Rekonsiliasi Arus Kas', kind: 'heading' as const },
      { label: 'Perubahan kas berdasarkan saldo dikurangi total arus kas yang terklasifikasi', current: cashReconciliation, previous: previousCashReconciliation },
    ] : []),
  ]);

  if (includeCogs) {
    const cogsRow = (label: string, key: keyof typeof cogs, kind?: Row['kind']): Row =>
      ({ label, current: cogs[key], previous: previousCogs[key], kind });
    doc.addPage();
    writeSection(doc, company, 'Lampiran Harga Pokok Penjualan', dates, [
      cogsRow('Persediaan Awal', 'beginningInventory'),
      cogsRow('Pencatatan saldo awal', 'openingInventory'),
      cogsRow('Penyesuaian stok', 'adjustments'),
      cogsRow('Pembelian Bersih', 'purchasedValue'),
      cogsRow('Persediaan Akhir', 'endingInventory'),
      ...(cogs.reportedCogs || previousCogs.reportedCogs ? [cogsRow('HPP dari Jurnal Beban', 'reportedCogs')] : []),
      cogsRow('Selisih persediaan terhadap HPP jurnal', 'inventoryDifference'),
      cogsRow('Harga Pokok Penjualan', 'cogs', 'total'),
      cogsRow('Pendapatan', 'totalRevenue'),
      cogsRow('Laba (Rugi) Kotor', 'grossProfit', 'total'),
    ]);
  }

  pageNumbers(doc);
  return doc;
}
