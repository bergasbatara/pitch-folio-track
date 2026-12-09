import { createEquityPdf } from '../lib/statementPdf';
import { type StatementReport, type BalanceSnapshot, EMPTY_BALANCE, getEquityValues } from '../lib/statementValues';
import { formatReportPeriod, formatReportRange, getReportPeriods, reportDateParam } from '../lib/reportPeriods';
import { ReportPeriodControls } from '../components/ReportPeriodControls';
import { MainLayout } from '@/components/layout/MainLayout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Download, Scale } from 'lucide-react';
import { subDays } from 'date-fns';
import { useEffect, useMemo, useState } from 'react';
import { useCompanyProfile } from '@/features/onboarding';
import { cn } from '@/lib/utils';
import { useErrorToast } from '@/shared/hooks/useErrorToast';
import { useToast } from '@/components/ui/use-toast';

export default function EquityStatement() {
  const [date, setDate] = useState(() => new Date());
  const [period, setPeriod] = useState<'yearToMonth' | 'yearly'>('yearToMonth');
  const { company, error: companyError } = useCompanyProfile();
  const [report, setReport] = useState<StatementReport | null>(null);
  const [startBalance, setStartBalance] = useState<BalanceSnapshot | null>(null);
  const [endBalance, setEndBalance] = useState<BalanceSnapshot | null>(null);
  const [comparison, setComparison] = useState<{
    report: StatementReport;
    startBalance: BalanceSnapshot;
    endBalance: BalanceSnapshot;
  } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { toast } = useToast();
  useErrorToast(companyError, 'Gagal memuat perusahaan');
  useErrorToast(loadError, 'Gagal memuat perubahan ekuitas');

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(value);
  };

  const { current, previous } = useMemo(() => getReportPeriods(date, period), [date, period]);
  const from = reportDateParam(current.start);
  const to = reportDateParam(current.end);
  const prevFrom = reportDateParam(previous.start);
  const prevTo = reportDateParam(previous.end);
  const periodLabel = formatReportPeriod(current, period);

  const reportKey = JSON.stringify([company?.id, period, from, to, prevFrom, prevTo]);
  const [request, setRequest] = useState<{ key: string; loaded: boolean }>();
  const reportReady = request?.key === reportKey && request.loaded;

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      if (!company?.id) return;
      setLoadError(null);
      try {
        const apiBase = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';
        const fetchJson = async (url: string) => {
          const res = await fetch(url, { cache: 'no-store', credentials: 'include', signal: controller.signal });
          if (!res.ok) {
            const body = await res.json().catch(() => ({}));
            throw new Error(body.message ?? 'Gagal memuat perubahan ekuitas');
          }
          return res.json();
        };

        const [currentReport, openingSnap, closingSnap, previousReport, previousOpening, previousClosing] = await Promise.all([
          fetchJson(`${apiBase}/companies/${company.id}/reports/range?from=${from}&to=${to}&ts=${Date.now()}`),
          fetchJson(`${apiBase}/companies/${company.id}/reports/balance?asOf=${reportDateParam(subDays(current.start, 1))}&ts=${Date.now()}`),
          fetchJson(`${apiBase}/companies/${company.id}/reports/balance?asOf=${to}&ts=${Date.now()}`),
          fetchJson(`${apiBase}/companies/${company.id}/reports/range?from=${prevFrom}&to=${prevTo}&ts=${Date.now()}`),
          fetchJson(`${apiBase}/companies/${company.id}/reports/balance?asOf=${reportDateParam(subDays(previous.start, 1))}&ts=${Date.now()}`),
          fetchJson(`${apiBase}/companies/${company.id}/reports/balance?asOf=${prevTo}&ts=${Date.now()}`),
        ]);
        if (controller.signal.aborted) return;

        setReport(currentReport);
        setStartBalance(openingSnap);
        setEndBalance(closingSnap);
        setComparison({ report: previousReport, startBalance: previousOpening, endBalance: previousClosing });
        setRequest({ key: reportKey, loaded: true });
      } catch (err: any) {
        if (controller.signal.aborted) return;
        setRequest({ key: reportKey, loaded: false });
        setReport(null);
        setStartBalance(null);
        setEndBalance(null);
        setLoadError(err.message ?? 'Gagal memuat perubahan ekuitas');
        toast({ title: 'Gagal memuat', description: err.message, variant: 'destructive' });
      }
    };
    load();
    return () => controller.abort();
  }, [company?.id, current, previous, from, to, prevFrom, prevTo, reportKey, toast]);

  const endCategories = endBalance?.categories ?? EMPTY_BALANCE;
  const equity = getEquityValues(report, startBalance?.categories ?? EMPTY_BALANCE, endCategories);
  const { beginningEquity, endingEquity, netIncome, additionalCapital, withdrawals, otherMovement } = equity;
  const totalRevenue = report?.totals.revenue ?? 0;
  const totalExpenses = report?.totals.expense ?? 0;
  const retainedEarnings = endCategories.retainedEarnings;
  const previousEquity = comparison
    ? getEquityValues(comparison.report, comparison.startBalance.categories, comparison.endBalance.categories)
    : null;

  const exportToPDF = () => {
    if (!previousEquity) return;
    const doc = createEquityPdf(company?.name ?? '', { current, previous }, equity, previousEquity);
    doc.save(`Ekuitas_${from}_${to}.pdf`);
  };

  return (
    <MainLayout>
      <div className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
              <Scale className="h-6 w-6" />
              Laporan Perubahan Ekuitas
            </h1>
            <p className="text-muted-foreground">Perubahan modal pemilik</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <ReportPeriodControls<typeof period> date={date} period={period} periods={['yearToMonth', 'yearly']} label={periodLabel}
              onDateChange={setDate} onPeriodChange={setPeriod} />
            <Button onClick={exportToPDF} className="gap-2" disabled={!reportReady}>
              <Download className="h-4 w-4" />
              Ekspor PDF
            </Button>
          </div>
        </div>

        <p className="text-sm text-muted-foreground">{formatReportRange(current)} · Pembanding {formatReportRange(previous)}</p>

        {reportReady ? (
          <>
            <Card>
              <CardHeader>
                <CardTitle>Perubahan Ekuitas</CardTitle>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="flex justify-between items-center p-4 bg-muted/50 rounded-lg">
                  <span className="font-medium">Ekuitas Awal Periode</span>
                  <span className="text-lg font-bold">{formatCurrency(beginningEquity)}</span>
                </div>

                <div className="space-y-3 pl-4 border-l-2 border-primary/30">
                  <div className="flex justify-between items-center">
                    <span>Tambah: Laba Bersih Periode Ini</span>
                    <span className={cn('font-semibold', netIncome >= 0 ? 'text-emerald-500' : 'text-destructive')}>
                      {netIncome >= 0 ? '+' : ''}{formatCurrency(netIncome)}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span>Setoran Modal Neto</span>
                    <span className="font-semibold text-emerald-500">+{formatCurrency(additionalCapital)}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span>Penarikan Modal Neto</span>
                    <span className="font-semibold text-destructive">{formatCurrency(withdrawals ? -withdrawals : 0)}</span>
                  </div>
                  {otherMovement !== 0 && (
                    <div className="flex justify-between items-center">
                      <span>Perubahan Ekuitas Lainnya</span>
                      <span className="font-semibold">{formatCurrency(otherMovement)}</span>
                    </div>
                  )}
                </div>

                <div className="flex justify-between items-center p-4 bg-primary/10 rounded-lg border border-primary/30">
                  <span className="font-bold text-lg">Ekuitas Akhir Periode</span>
                  <span className="text-2xl font-bold text-primary">{formatCurrency(endingEquity)}</span>
                </div>
                {previousEquity && (
                  <p className="text-sm text-muted-foreground">
                    Pembanding · Ekuitas awal {formatCurrency(previousEquity.beginningEquity)}
                    {' · '}Laba bersih {formatCurrency(previousEquity.netIncome)}
                    {' · '}Ekuitas akhir {formatCurrency(previousEquity.endingEquity)}
                  </p>
                )}
              </CardContent>
            </Card>

            {/* Summary breakdown */}
            <div className="grid md:grid-cols-3 gap-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Modal Disetor</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground mb-1">Saldo modal pemilik per akhir periode</p>
                  <p className="text-2xl font-bold text-emerald-500">{formatCurrency(endCategories.equityCapital)}</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Saldo Laba</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground mb-1">Akumulasi laba ditahan dan laba berjalan</p>
                  <p className="text-2xl font-bold text-primary">{formatCurrency(retainedEarnings)}</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Laba Bersih Periode Ini</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground mb-1">Pendapatan {formatCurrency(totalRevenue)} dikurangi beban {formatCurrency(totalExpenses)}</p>
                  <p className={cn('text-2xl font-bold', netIncome >= 0 ? 'text-emerald-500' : 'text-destructive')}>
                    {formatCurrency(netIncome)}
                  </p>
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
