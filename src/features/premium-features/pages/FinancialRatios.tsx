import { useEffect, useState } from 'react';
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
const formatPercent = (value: RatioValue) => (value === null ? '—' : `${value.toLocaleString('id-ID', { maximumFractionDigits: 2 })}%`);
const formatRatio = (value: RatioValue) => (value === null ? '—' : `${value.toLocaleString('id-ID', { maximumFractionDigits: 2 })}x`);

function RatioCard({ label, value, description }: { label: string; value: string; description: string }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-2xl font-bold text-foreground">{value}</p>
        <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      </CardContent>
    </Card>
  );
}

export default function FinancialRatios() {
  const { company, error: companyError } = useCompanyProfile();
  const today = toDateInputValue(new Date());
  const [from, setFrom] = useState(`${new Date().getFullYear()}-01-01`);
  const [to, setTo] = useState(today);
  const [data, setData] = useState<FinancialRatiosData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  useErrorToast(companyError, 'Gagal memuat perusahaan');
  useErrorToast(error, 'Gagal memuat rasio keuangan');

  const loadRatios = async () => {
    if (!company?.id) return;

    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ from, to, asOf: to });
      const response = await fetch(
        `${import.meta.env.VITE_API_URL ?? 'http://localhost:3000'}/companies/${company.id}/reports/ratios?${params}`,
        { credentials: 'include' },
      );
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.message ?? 'Tidak dapat memuat rasio keuangan');
      setData(body);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError : new Error('Tidak dapat memuat rasio keuangan'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRatios();
  }, [company?.id]);

  const requireData = data;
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
            <Button onClick={() => void loadRatios()} disabled={loading || !company?.id}>
              <RefreshCw className="mr-2 h-4 w-4" />{loading ? 'Memuat...' : 'Perbarui'}
            </Button>
          </div>
        </div>

        {!requireData && !loading && <Card><CardContent className="py-8 text-center text-muted-foreground">Belum ada data rasio untuk periode ini.</CardContent></Card>}

        {requireData && (
          <>
            <section className="space-y-3">
              <h2 className="text-lg font-semibold">Likuiditas</h2>
              <div className="grid gap-4 md:grid-cols-2">
                <RatioCard label="Current Ratio" value={formatPercent(requireData.liquidity.currentRatioPct)} description="Aset lancar ÷ liabilitas lancar" />
                <RatioCard label="Cash Ratio" value={formatPercent(requireData.liquidity.cashRatioPct)} description="Kas dan bank ÷ liabilitas lancar" />
              </div>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-semibold">Manajemen Utang</h2>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                <RatioCard label="Modal Kerja Bersih" value={formatCurrency(requireData.debtManagement.netWorkingCapital ?? 0)} description="Aset lancar − liabilitas lancar" />
                <RatioCard label="Debt to Equity" value={formatRatio(requireData.debtManagement.debtToEquity)} description="Total liabilitas ÷ total ekuitas" />
                <RatioCard label="Debt to Assets" value={formatRatio(requireData.debtManagement.debtToAssets)} description="Total liabilitas ÷ total aset" />
                <RatioCard label="Equity to Assets" value={formatRatio(requireData.debtManagement.equityToAssets)} description="Total ekuitas ÷ total aset" />
                <RatioCard label="Net IBD to Equity" value={formatRatio(requireData.debtManagement.netInterestBearingDebtToEquity)} description="(Utang berbunga − kas) ÷ ekuitas" />
                <RatioCard label="Interest Coverage" value={formatRatio(requireData.debtManagement.interestCoverageRatio)} description="EBIT ÷ beban bunga" />
                <RatioCard label="IBD to EBITDA" value={formatRatio(requireData.debtManagement.interestBearingDebtToEbitda)} description="Utang berbunga ÷ EBITDA" />
              </div>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-semibold">Profitabilitas</h2>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                <RatioCard label="Gross Profit Margin" value={formatPercent(requireData.profitability.grossProfitMarginPct)} description="Laba kotor ÷ penjualan bersih" />
                <RatioCard label="Operating Profit Margin" value={formatPercent(requireData.profitability.operatingProfitMarginPct)} description="EBIT ÷ penjualan bersih" />
                <RatioCard label="EBITDA Margin" value={formatPercent(requireData.profitability.ebitdaMarginPct)} description="EBITDA ÷ penjualan bersih" />
                <RatioCard label="Net Profit Margin" value={formatPercent(requireData.profitability.netProfitMarginPct)} description="Laba bersih ÷ penjualan bersih" />
                <RatioCard label="Return on Assets" value={formatPercent(requireData.profitability.roaPct)} description="Laba bersih ÷ total aset" />
                <RatioCard label="Return on Equity" value={formatPercent(requireData.profitability.roePct)} description="Laba bersih ÷ total ekuitas" />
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
