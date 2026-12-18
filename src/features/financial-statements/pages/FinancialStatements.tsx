import { isCogsAccount, isOtherRevenue } from '../lib/statementValues';
import { CompleteReportExportButton } from '../components/CompleteReportExportButton';
import { formatReportPeriod, formatReportRange, getReportPeriods, reportDateParam, REPORT_PERIOD_LABELS } from '../lib/reportPeriods';
import { ReportPeriodControls, STANDARD_PERIODS } from '../components/ReportPeriodControls';
import { useEffect, useMemo, useState } from 'react';
import { MainLayout } from '@/components/layout/MainLayout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Download, FileText } from 'lucide-react';
import { useCompanyProfile } from '@/features/onboarding';
import { cn } from '@/lib/utils';
import jsPDF from 'jspdf';
import { useToast } from '@/components/ui/use-toast';
import { useErrorToast } from '@/shared/hooks/useErrorToast';

const formatCurrency = (value: number) => {
  return `Rp ${value.toLocaleString('id-ID')}`;
};

type PeriodType = 'daily' | 'weekly' | 'monthly' | 'yearly';

type ReportData = {
  from: string;
  to: string;
  totals: {
    revenue: number;
    expense: number;
    netProfit: number;
    cashIn: number;
    cashOut: number;
    netCash: number;
    receivableChange: number;
    payableChange: number;
  };
  byType: Record<string, number>;
  accounts: Array<{
    id: string;
    code: string;
    name: string;
    type: string;
    normalBalance: string;
    debit: number;
    credit: number;
    net: number;
  }>;
};

const lower = (value: string) => value.toLowerCase();

const hasKeyword = (value: string, keywords: string[]) =>
  keywords.some((keyword) => lower(value).includes(keyword));

const isTaxExpenseAccount = (name: string) =>
  hasKeyword(name, ['pajak']);

const isOtherExpenseAccount = (name: string) =>
  hasKeyword(name, ['lain', 'bunga', 'administrasi bank']);

export default function FinancialStatements() {
  const [date, setDate] = useState<Date>(new Date());
  const [period, setPeriod] = useState<PeriodType>('daily');
  const { company, error: companyError } = useCompanyProfile();
  const [report, setReport] = useState<ReportData | null>(null);
  const [prevReport, setPrevReport] = useState<ReportData | null>(null);
  const { toast } = useToast();
  useErrorToast(companyError, 'Gagal memuat perusahaan');

  const { current, previous } = useMemo(() => getReportPeriods(date, period), [date, period]);
  const from = reportDateParam(current.start);
  const to = reportDateParam(current.end);
  const prevFrom = reportDateParam(previous.start);
  const prevTo = reportDateParam(previous.end);
  const periodLabel = formatReportPeriod(current, period);
  const prevPeriodLabel = formatReportPeriod(previous, period);

  const reportKey = JSON.stringify([company?.id, period, from, to, prevFrom, prevTo]);
  const [request, setRequest] = useState<{ key: string; loaded: boolean }>();
  const reportReady = request?.key === reportKey && request.loaded;

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      if (!company?.id) return;
      try {
        const fetchReport = async (rangeFrom: string, rangeTo: string) => {
          const url = period === 'daily'
            ? `${import.meta.env.VITE_API_URL ?? 'http://localhost:3000'}/companies/${company.id}/reports/daily?date=${rangeFrom}&ts=${Date.now()}`
            : `${import.meta.env.VITE_API_URL ?? 'http://localhost:3000'}/companies/${company.id}/reports/range?from=${rangeFrom}&to=${rangeTo}&ts=${Date.now()}`;
          const res = await fetch(url, {
            cache: 'no-store',
            credentials: 'include',
            signal: controller.signal,
          });
          if (!res.ok) {
            const body = await res.json().catch(() => ({}));
            throw new Error(body.message ?? 'Gagal memuat laporan');
          }
          return res.json();
        };

        const [currentData, prevData] = await Promise.all([
          fetchReport(from, to),
          fetchReport(prevFrom, prevTo),
        ]);
        if (controller.signal.aborted) return;

        if (currentData) {
          setReport(currentData);
        }
        if (prevData) {
          setPrevReport(prevData);
        }
        setRequest({ key: reportKey, loaded: true });
      } catch (err: any) {
        if (controller.signal.aborted) return;
        setRequest({ key: reportKey, loaded: false });
        setReport(null);
        setPrevReport(null);
        toast({ title: 'Gagal memuat', description: err.message, variant: 'destructive' });
      }
    };
    load();
    return () => controller.abort();
  }, [company?.id, period, from, to, prevFrom, prevTo, reportKey, toast]);

  const revenueAccounts = report?.accounts
    .filter((acc) => acc.type === 'revenue' && acc.net !== 0)
    .sort((a, b) => b.net - a.net) ?? [];
  const expenseAccounts = report?.accounts
    .filter((acc) => acc.type === 'expense' && acc.net !== 0)
    .sort((a, b) => b.net - a.net) ?? [];
  const prevExpenseAccounts = prevReport?.accounts
    .filter((acc) => acc.type === 'expense' && acc.net !== 0)
    .sort((a, b) => b.net - a.net) ?? [];

  const cogsAccounts = expenseAccounts.filter((acc) => isCogsAccount(acc));
  const prevCogsAccounts = prevExpenseAccounts.filter((acc) => isCogsAccount(acc));
  const taxExpenseAccounts = expenseAccounts.filter((acc) => !isCogsAccount(acc) && isTaxExpenseAccount(acc.name));
  const prevTaxExpenseAccounts = prevExpenseAccounts.filter((acc) => !isCogsAccount(acc) && isTaxExpenseAccount(acc.name));
  const otherExpenseAccounts = expenseAccounts.filter((acc) => !isCogsAccount(acc) && !isTaxExpenseAccount(acc.name) && isOtherExpenseAccount(acc.name));
  const prevOtherExpenseAccounts = prevExpenseAccounts.filter((acc) => !isCogsAccount(acc) && !isTaxExpenseAccount(acc.name) && isOtherExpenseAccount(acc.name));
  const otherRevenueAccounts = revenueAccounts.filter((acc) => isOtherRevenue(acc));
  const prevRevenueAccounts = prevReport?.accounts
    .filter((acc) => acc.type === 'revenue' && acc.net !== 0)
    .sort((a, b) => b.net - a.net) ?? [];
  const prevOtherRevenueAccounts = prevRevenueAccounts.filter((acc) => isOtherRevenue(acc));
  const operatingExpenseAccounts = expenseAccounts.filter(
    (acc) => !isCogsAccount(acc) && !isTaxExpenseAccount(acc.name) && !isOtherExpenseAccount(acc.name),
  );
  const prevOperatingExpenseAccounts = prevExpenseAccounts.filter(
    (acc) => !isCogsAccount(acc) && !isTaxExpenseAccount(acc.name) && !isOtherExpenseAccount(acc.name),
  );

  const totalPendapatan = report?.totals.revenue ?? 0;
  const totalBeban = report?.totals.expense ?? 0;
  const labaRugi = report?.totals.netProfit ?? 0;
  const prevTotalPendapatan = prevReport?.totals.revenue ?? 0;
  const prevTotalBeban = prevReport?.totals.expense ?? 0;
  const prevLabaRugi = prevReport?.totals.netProfit ?? 0;
  const totalHpp = cogsAccounts.reduce((sum, acc) => sum + acc.net, 0);
  const prevTotalHpp = prevCogsAccounts.reduce((sum, acc) => sum + acc.net, 0);
  const totalBebanUsaha = operatingExpenseAccounts.reduce((sum, acc) => sum + acc.net, 0);
  const prevTotalBebanUsaha = prevOperatingExpenseAccounts.reduce((sum, acc) => sum + acc.net, 0);
  const totalPendapatanLain = otherRevenueAccounts.reduce((sum, acc) => sum + acc.net, 0);
  const prevTotalPendapatanLain = prevOtherRevenueAccounts.reduce((sum, acc) => sum + acc.net, 0);
  const totalBebanLain = otherExpenseAccounts.reduce((sum, acc) => sum + acc.net, 0);
  const prevTotalBebanLain = prevOtherExpenseAccounts.reduce((sum, acc) => sum + acc.net, 0);
  const totalPajak = taxExpenseAccounts.reduce((sum, acc) => sum + acc.net, 0);
  const prevTotalPajak = prevTaxExpenseAccounts.reduce((sum, acc) => sum + acc.net, 0);
  const labaKotor = totalPendapatan - totalPendapatanLain - totalHpp;
  const prevLabaKotor = prevTotalPendapatan - prevTotalPendapatanLain - prevTotalHpp;
  const labaUsaha = labaKotor - totalBebanUsaha;
  const prevLabaUsaha = prevLabaKotor - prevTotalBebanUsaha;
  const labaSebelumPajak = labaUsaha + (totalPendapatanLain - totalBebanLain);
  const prevLabaSebelumPajak = prevLabaUsaha + (prevTotalPendapatanLain - prevTotalBebanLain);

  const periodTitle = REPORT_PERIOD_LABELS[period];

  const exportToPDF = () => {
    const doc = new jsPDF('p', 'mm', 'a4');
    const pageW = 210;
    const marginL = 15;
    const marginR = 15;
    const contentW = pageW - marginL - marginR;

    const fmtNum = (v: number) => {
      if (v === 0) return '-';
      return new Intl.NumberFormat('id-ID').format(v);
    };

    // Header
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.text(company?.name || '[Nama Perusahaan]', marginL, 18);
    doc.setFontSize(11);
    doc.text('Laporan Laba Rugi', marginL, 24);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(`Periode ${formatReportRange(current)} | Pembanding ${formatReportRange(previous)}`, marginL, 30);
    doc.setFontSize(9);
    doc.text('(Dinyatakan dalam Rupiah, kecuali dinyatakan lain)', marginL, 36);
    doc.setDrawColor(0);
    doc.setLineWidth(0.8);
    doc.line(marginL, 39, pageW - marginR, 39);

    // Table columns
    const colPos = marginL;
    const colCat = marginL + 105;
    const colP2 = marginL + 140;
    const colP1 = pageW - marginR;

    let y = 46;

    // Table header
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.text('Pos', colPos, y);
    doc.text('Catatan', colCat, y, { align: 'right' });
    doc.text(periodLabel, colP2 + 10, y, { align: 'right' });
    doc.text(prevPeriodLabel, colP1, y, { align: 'right' });
    doc.setLineWidth(0.5);
    doc.line(marginL, y + 2, pageW - marginR, y + 2);
    y += 7;

    const addRow = (label: string, catatan: string, val2: string, val1: string, bold = false, indent = 0) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.text(label, colPos + indent, y);
      if (catatan) doc.text(catatan, colCat, y, { align: 'right' });
      doc.text(val2, colP2 + 10, y, { align: 'right' });
      doc.text(val1, colP1, y, { align: 'right' });
      y += 5.5;
    };

    const prevAccountMap = new Map(prevReport?.accounts.map((acc) => [acc.id, acc]) ?? []);

    // Pendapatan
    addRow('Penjualan', '11', fmtNum(totalPendapatan - totalPendapatanLain), fmtNum(prevTotalPendapatan - prevTotalPendapatanLain), false);
    // HPP
    addRow('Harga Pokok Penjualan', '12', fmtNum(totalHpp), fmtNum(prevTotalHpp), false);
    y += 1;
    addRow('LABA KOTOR', '', fmtNum(labaKotor), fmtNum(prevLabaKotor), true);
    y += 3;

    // Beban Usaha
    doc.setFont('helvetica', 'bold');
    doc.text('Beban Usaha', colPos, y);
    y += 5.5;

    const comparableExpenses = [...operatingExpenseAccounts, ...prevOperatingExpenseAccounts
      .filter(a => !operatingExpenseAccounts.some(current => current.id === a.id)).map(a => ({...a, net: 0}))];
    comparableExpenses.forEach((acc) => {
      const prevNet = prevAccountMap.get(acc.id)?.net ?? 0;
      addRow(`${acc.name}`, '', fmtNum(acc.net), fmtNum(prevNet), false, 4);
    });
    if (comparableExpenses.length === 0) {
      addRow('Beban Umum dan Administrasi', '15', fmtNum(0), fmtNum(0), false, 4);
      addRow('Beban Penjualan', '13', fmtNum(0), fmtNum(0), false, 4);
    }
    addRow('Total Beban Usaha', '', fmtNum(totalBebanUsaha), fmtNum(prevTotalBebanUsaha), true);
    y += 2;

    // Beban/Pendapatan lain-lain
    const otherNet = totalPendapatanLain - totalBebanLain;
    const prevOtherNet = prevTotalPendapatanLain - prevTotalBebanLain;
    addRow('Beban/Pendapatan lain-lain', '14a.b.', fmtNum(otherNet), fmtNum(prevOtherNet), false);
    y += 1;

    // Laba usaha dan laba sebelum pajak
    addRow('LABA USAHA', '', fmtNum(labaUsaha), fmtNum(prevLabaUsaha), true);
    addRow('LABA SEBELUM PAJAK', '', fmtNum(labaSebelumPajak), fmtNum(prevLabaSebelumPajak), true);
    y += 2;

    // Pajak
    addRow('Taksiran Pajak Penghasilan', '', fmtNum(totalPajak), fmtNum(prevTotalPajak), false);
    y += 1;

    // Laba Bersih
    doc.setLineWidth(0.3);
    doc.line(marginL, y, pageW - marginR, y);
    y += 4;
    addRow('LABA BERSIH', '', fmtNum(labaRugi), fmtNum(prevLabaRugi), true);

    // Footer note
    y += 8;
    doc.setFontSize(8);
    doc.setFont('helvetica', 'italic');
    const footer = 'Lihat catatan atas laporan keuangan terlampir yang merupakan bagian yang tidak terpisahkan dari laporan keuangan secara keseluruhan';
    const footerLines = doc.splitTextToSize(footer, contentW);
    doc.text(footerLines, marginL, y);

    // Page number
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text('1/1', pageW / 2, 285, { align: 'center' });

    doc.save(`Laporan_Laba_Rugi_${from}_${to}.pdf`);
  };

  return (
    <MainLayout>
      <div className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
              <FileText className="h-6 w-6" />
              Laporan Keuangan
            </h1>
            <p className="text-muted-foreground">Laporan keuangan {periodTitle.toLowerCase()}</p>
          </div>
          <div className="flex gap-2 flex-wrap">
            <ReportPeriodControls<typeof period> date={date} period={period} periods={STANDARD_PERIODS} label={periodLabel}
              onDateChange={setDate} onPeriodChange={setPeriod} />
            <Button onClick={exportToPDF} variant="outline" className="gap-2" disabled={!reportReady}>
              <Download className="h-4 w-4" />
              Ekspor PDF
            </Button>
            {company?.id && (
              <CompleteReportExportButton key={reportKey} companyId={company.id} companyName={company.name}
                periods={{ current, previous }}
                report={reportReady ? report : null} previousReport={reportReady ? prevReport : null} />
            )}
          </div>
        </div>

        <p className="text-sm text-muted-foreground">{formatReportRange(current)} · Pembanding {formatReportRange(previous)}</p>

        {reportReady ? (
          <>
            <Card className={cn(labaRugi >= 0 ? 'border-emerald-500/50' : 'border-destructive/50')}>
              <CardContent className="py-4">
                <div className="flex justify-between items-center">
                  <div>
                    <span className="text-lg font-bold">Laba Rugi {periodTitle}</span>
                    <p className="text-sm text-muted-foreground">Pembanding {formatCurrency(prevLabaRugi)}</p>
                  </div>
                  <span className={cn('text-xl font-bold', labaRugi >= 0 ? 'text-emerald-500' : 'text-destructive')}>
                    {formatCurrency(labaRugi)}
                  </span>
                </div>
              </CardContent>
            </Card>

            {/* Cash flow summary */}
            <div className="grid gap-4 sm:grid-cols-3">
              <Card>
                <CardContent className="py-4">
                  <p className="text-sm text-muted-foreground">Kas Masuk</p>
                  <p className="text-lg font-bold text-emerald-500">{formatCurrency(report?.totals.cashIn ?? 0)}</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="py-4">
                  <p className="text-sm text-muted-foreground">Kas Keluar</p>
                  <p className="text-lg font-bold text-destructive">{formatCurrency(report?.totals.cashOut ?? 0)}</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="py-4">
                  <p className="text-sm text-muted-foreground">Arus Kas Bersih</p>
                  <p className={cn('text-lg font-bold', (report?.totals.netCash ?? 0) >= 0 ? 'text-emerald-500' : 'text-destructive')}>
                    {formatCurrency(report?.totals.netCash ?? 0)}
                  </p>
                </CardContent>
              </Card>
            </div>

            <div className="grid gap-6 md:grid-cols-2">
              <Card>
                <CardHeader className="pb-3"><CardTitle className="text-lg">Pendapatan</CardTitle></CardHeader>
                <CardContent>
                  {revenueAccounts.length ? (
                    revenueAccounts.map((acc) => (
                      <div key={acc.id} className="flex justify-between py-2 border-b border-border/50">
                        <span>{acc.code} - {acc.name}</span><span>{formatCurrency(acc.net)}</span>
                      </div>
                    ))
                  ) : (
                    <div className="text-sm text-muted-foreground py-2">Tidak ada pendapatan pada periode ini.</div>
                  )}
                  <div className="flex justify-between py-2 font-bold"><span>Total</span><span>{formatCurrency(totalPendapatan)}</span></div>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-3"><CardTitle className="text-lg">Beban</CardTitle></CardHeader>
                <CardContent>
                  {expenseAccounts.length ? (
                    expenseAccounts.map((acc) => (
                      <div key={acc.id} className="flex justify-between py-2 border-b border-border/50">
                        <span>{acc.code} - {acc.name}</span><span>{formatCurrency(acc.net)}</span>
                      </div>
                    ))
                  ) : (
                    <div className="text-sm text-muted-foreground py-2">Tidak ada beban pada periode ini.</div>
                  )}
                  <div className="flex justify-between py-2 font-bold"><span>Total</span><span>{formatCurrency(totalBeban)}</span></div>
                </CardContent>
              </Card>
            </div>
          </>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            {request?.key === reportKey || !company?.id ? 'Laporan belum tersedia.' : 'Memuat laporan…'}
          </p>
        )}
      </div>
    </MainLayout>
  );
}
