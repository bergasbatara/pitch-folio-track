import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { parseISO, subYears } from 'date-fns';
import { Link } from 'react-router-dom';
import { ExportTable } from '@/features/financial-statements/components/ExportTable';
import { MainLayout } from '@/components/layout/MainLayout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCompanyProfile } from '@/features/onboarding';
import { useErrorToast } from '@/shared/hooks/useErrorToast';
import { BarChart3, RefreshCw } from 'lucide-react';

type RatioValue = number | null;

type FinancialRatiosData = {
  from: string;
  to: string;
  asOf: string;
  inputs: Record<string, number>;
  liquidity: Record<string, RatioValue>;
  debtManagement: Record<string, RatioValue>;
  profitability: Record<string, RatioValue>;
};

const toDateInputValue = (date: Date) => {
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 10);
};

const formatCurrency = (value: number) => `Rp ${value.toLocaleString('id-ID')}`;
const formatPercent = (value: RatioValue) => (value == null ? 'Tidak tersedia' : `${value.toLocaleString('id-ID', { maximumFractionDigits: 2 })}%`);
const formatRatio = (value: RatioValue) => (value == null ? 'Tidak tersedia' : `${value.toLocaleString('id-ID', { maximumFractionDigits: 2 })}x`);

const metrics = [
  { label: 'Current Ratio', description: 'Aset lancar ÷ liabilitas lancar', format: (data: FinancialRatiosData) => formatPercent(data.liquidity.currentRatioPct) },
  { label: 'Cash Ratio', description: 'Kas dan bank ÷ liabilitas lancar', format: (data: FinancialRatiosData) => formatPercent(data.liquidity.cashRatioPct) },
  { label: 'Modal Kerja Bersih', description: 'Aset lancar − liabilitas lancar', format: (data: FinancialRatiosData) => formatCurrency(data.debtManagement.netWorkingCapital ?? 0) },
  { label: 'Debt to Equity', description: 'Total liabilitas ÷ total ekuitas', format: (data: FinancialRatiosData) => formatRatio(data.debtManagement.debtToEquity) },
  { label: 'Debt to Assets', description: 'Total liabilitas ÷ total aset', format: (data: FinancialRatiosData) => formatRatio(data.debtManagement.debtToAssets) },
  { label: 'Equity to Assets', description: 'Total ekuitas ÷ total aset', format: (data: FinancialRatiosData) => formatRatio(data.debtManagement.equityToAssets) },
  { label: 'Net IBD to Equity', description: '(Utang berbunga − kas) ÷ ekuitas', format: (data: FinancialRatiosData) => formatRatio(data.debtManagement.netInterestBearingDebtToEquity) },
  { label: 'Interest Coverage', description: 'EBIT ÷ beban bunga', format: (data: FinancialRatiosData) => formatRatio(data.debtManagement.interestCoverageRatio) },
  { label: 'IBD to EBITDA', description: 'Utang berbunga ÷ EBITDA', format: (data: FinancialRatiosData) => formatRatio(data.debtManagement.interestBearingDebtToEbitda) },
  { label: 'Gross Profit Margin', description: 'Laba kotor ÷ penjualan bersih', format: (data: FinancialRatiosData) => formatPercent(data.profitability.grossProfitMarginPct) },
  { label: 'Operating Profit Margin', description: 'EBIT ÷ penjualan bersih', format: (data: FinancialRatiosData) => formatPercent(data.profitability.operatingProfitMarginPct) },
  { label: 'EBITDA Margin', description: 'EBITDA ÷ penjualan bersih', format: (data: FinancialRatiosData) => formatPercent(data.profitability.ebitdaMarginPct) },
  { label: 'Net Profit Margin', description: 'Laba bersih ÷ penjualan bersih', format: (data: FinancialRatiosData) => formatPercent(data.profitability.netProfitMarginPct) },
  { label: 'Return on Assets', description: 'Laba bersih ÷ total aset', format: (data: FinancialRatiosData) => formatPercent(data.profitability.roaPct) },
  { label: 'Return on Equity', description: 'Laba bersih ÷ total ekuitas', format: (data: FinancialRatiosData) => formatPercent(data.profitability.roePct) },
];

function RatioCard({ index, current, previous }: { index: number; current: FinancialRatiosData; previous: FinancialRatiosData }) {
  const {label, description, format} = metrics[index];
  const value = format(current);
  const prior = format(previous);
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-2xl font-bold text-foreground">{value}</p>
        <p className="text-sm text-muted-foreground">Pembanding · {prior}</p>
        <p className="mt-1 text-xs text-muted-foreground">{value === 'Tidak tersedia' || prior === 'Tidak tersedia' ? 'Penyebut nol atau negatif. ' : ''}{description}</p>
      </CardContent>
    </Card>
  );
}

export default function FinancialRatios() {
  const { company, error: companyError } = useCompanyProfile();
  const today = toDateInputValue(new Date());
  const [from, setFrom] = useState(`${new Date().getFullYear()}-01-01`);
  const [to, setTo] = useState(today);
  const invalid = !from || !to || from > to;
  const query = useQuery({
    queryKey: ['financial-ratios', company?.id, from, to],
    enabled: !!company?.id && !invalid, retry: false,
    queryFn: async ({signal}) => {
      const read = async (from: string, to: string): Promise<FinancialRatiosData> => {
        const params = new URLSearchParams({from, to, asOf: to});
        const response = await fetch(
          `${import.meta.env.VITE_API_URL ?? 'http://localhost:3000'}/companies/${company.id}/reports/ratios?${params}`,
          {credentials: 'include', cache: 'no-store', signal});
        if (!response.ok) throw new Error('Tidak dapat memuat rasio keuangan');
        return response.json();
      };
      const prior = (date: string) => toDateInputValue(subYears(parseISO(date),1));
      return Promise.all([read(from,to), read(prior(from), prior(to))]);
    },
  });
  useErrorToast(companyError, 'Gagal memuat perusahaan');
  useErrorToast(query.error?.message, 'Gagal memuat rasio keuangan');
  const loading = query.isFetching;
  const [requireData, previous] = query.isError || loading ? [] : query.data ?? [];
  const inputs = requireData?.inputs;

  return (
    <MainLayout>
      <div className="space-y-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="h-6 w-6 text-primary" />
              <h1 className="text-2xl font-bold">Rasio Keuangan</h1>
            </div>
            <p className="mt-1 text-muted-foreground">Analisis likuiditas, struktur utang, dan profitabilitas dari jurnal yang telah diposting.</p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm font-medium">Dari<Input className="mt-1" type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
            <label className="text-sm font-medium">Sampai<Input className="mt-1" type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
            <Button onClick={() => void query.refetch()} disabled={loading || !company?.id || !from || !to || from > to}>
              <RefreshCw className="mr-2 h-4 w-4" />{loading ? 'Memuat...' : 'Perbarui'}
            </Button>
          </div>
        </div>

        {!requireData && !loading && <Card><CardContent className="py-8 text-center text-muted-foreground">{invalid ? 'Periksa rentang tanggal.' : 'Belum ada data rasio untuk periode ini.'}</CardContent></Card>}

        {requireData && previous && (
          <>
            <div className="flex flex-wrap items-center gap-4">
              <Link className="underline" to={`/neraca-saldo?from=${from}&to=${to}`}>Jurnal periode laporan</Link>
              <Link className="underline" to={`/neraca-saldo?from=${previous.from}&to=${previous.to}`}>Pembanding · {previous.from} – {previous.to}</Link>
              <ExportTable name={`Rasio_${from}_${to}`} rows={() => [
                [company.name], ['Rasio', from + ' – ' + to, previous.from + ' – ' + previous.to, 'Rumus'],
                ...metrics.map(m => [m.label, m.format(requireData), m.format(previous), m.description]),
                ['Tidak tersedia berarti penyebut nol atau negatif.'],
              ]}/>
            </div>
            <section className="space-y-3">
              <h2 className="text-lg font-semibold">Likuiditas</h2>
              <div className="grid gap-4 md:grid-cols-2">
                <RatioCard index={0} current={requireData} previous={previous} />
                <RatioCard index={1} current={requireData} previous={previous} />
              </div>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-semibold">Manajemen Utang</h2>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                <RatioCard index={2} current={requireData} previous={previous} />
                <RatioCard index={3} current={requireData} previous={previous} />
                <RatioCard index={4} current={requireData} previous={previous} />
                <RatioCard index={5} current={requireData} previous={previous} />
                <RatioCard index={6} current={requireData} previous={previous} />
                <RatioCard index={7} current={requireData} previous={previous} />
                <RatioCard index={8} current={requireData} previous={previous} />
              </div>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-semibold">Profitabilitas</h2>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                <RatioCard index={9} current={requireData} previous={previous} />
                <RatioCard index={10} current={requireData} previous={previous} />
                <RatioCard index={11} current={requireData} previous={previous} />
                <RatioCard index={12} current={requireData} previous={previous} />
                <RatioCard index={13} current={requireData} previous={previous} />
                <RatioCard index={14} current={requireData} previous={previous} />
              </div>
            </section>

            <Card>
              <CardHeader>
                <CardTitle>Dasar Perhitungan</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                {[
                  ['Penjualan Bersih', inputs.netSales], ['HPP', inputs.costOfSales], ['Laba Kotor', inputs.grossProfit],
                  ['EBIT', inputs.ebit], ['EBITDA', inputs.ebitda], ['Laba Bersih', inputs.netProfit],
                  ['Beban Bunga', inputs.interestExpense], ['Beban Pajak', inputs.taxExpense], ['Penyusutan & Amortisasi', inputs.depreciationAndAmortization],
                  ['Aset Lancar', inputs.currentAssets], ['Liabilitas Lancar', inputs.currentLiabilities], ['Utang Berbunga', inputs.interestBearingDebt],
                  ['Total Aset', inputs.totalAssets], ['Total Liabilitas', inputs.totalLiabilities], ['Total Ekuitas', inputs.totalEquity],
                ].map(([label, value]) => <div className="flex justify-between gap-4" key={label as string}><span className="text-muted-foreground">{label}</span><span className="font-medium">{formatCurrency(value as number)}</span></div>)}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </MainLayout>
  );
}
