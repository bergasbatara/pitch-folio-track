import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';

export type LedgerMonth = { month: string; pemasukan: number; biaya: number; profit: number; masuk: number; keluar: number; bersih: number; balance: number };
export type AssetBalance = { code: string; name: string; balance: number };
type DashboardLedger = { expenses: { date: string; total: number; category: string }[]; months: LedgerMonth[]; accounts: AssetBalance[] };

export function useDashboardLedger(companyId?: string) {
  const asOf = format(new Date(), 'yyyy-MM-dd');
  return useQuery({
    queryKey: ['dashboard-ledger', companyId, asOf],
    enabled: !!companyId,
    queryFn: async ({ signal }): Promise<DashboardLedger> => {
      const base = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';
      const response = await fetch(`${base}/companies/${companyId}/reports/dashboard-ledger?asOf=${asOf}`, {
        credentials: 'include', cache: 'no-store', signal,
      });
      if (!response.ok) throw new Error('Gagal memuat saldo jurnal');
      return response.json();
    },
  });
}
