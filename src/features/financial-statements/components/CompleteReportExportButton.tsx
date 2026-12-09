import { useEffect, useRef, useState } from 'react';
import { subDays } from 'date-fns';
import { Files } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { createCompleteStatementPdf } from '../lib/statementPdf';
import { reportDateParam, type getReportPeriods } from '../lib/reportPeriods';
import type { BalanceSnapshot, StatementReport } from '../lib/statementValues';

export function CompleteReportExportButton({
  companyId, companyName, periods, report, previousReport,
}: {
  companyId: string;
  companyName: string;
  periods: ReturnType<typeof getReportPeriods>;
  report: StatementReport | null;
  previousReport: StatementReport | null;
}) {
  const activeRequest = useRef<AbortController | null>(null);
  const [exporting, setExporting] = useState(false);
  const { toast } = useToast();

  useEffect(() => () => activeRequest.current?.abort(), []);

  const download = async () => {
    if (!report || !previousReport || activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setExporting(true);

    try {
      const apiBase = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';
      const snapshots = new Map<string, Promise<BalanceSnapshot>>();
      const fetchBalance = (date: Date) => {
        const asOf = reportDateParam(date);
        const existing = snapshots.get(asOf);
        if (existing) return existing;

        const request = fetch(`${apiBase}/companies/${companyId}/reports/balance?asOf=${asOf}`, {
          credentials: 'include', cache: 'no-store', signal: controller.signal,
        }).then((response): Promise<BalanceSnapshot> => {
          if (!response.ok) throw new Error('Gagal memuat saldo untuk paket laporan.');
          return response.json();
        });
        snapshots.set(asOf, request);
        return request;
      };

      const { current, previous } = periods;
      const [opening, closing, previousOpening, previousClosing] = await Promise.all([
        fetchBalance(subDays(current.start, 1)),
        fetchBalance(current.end),
        fetchBalance(subDays(previous.start, 1)),
        fetchBalance(previous.end),
      ]);
      if (controller.signal.aborted) return;

      const doc = createCompleteStatementPdf(companyName, periods, {
        current: { report, opening, closing },
        previous: { report: previousReport, opening: previousOpening, closing: previousClosing },
      });
      doc.save(`Paket_Laporan_Keuangan_${reportDateParam(current.start)}_${reportDateParam(current.end)}.pdf`);
    } catch {
      if (!controller.signal.aborted) {
        toast({
          title: 'Paket PDF gagal dibuat',
          description: 'Muat ulang laporan dan coba lagi.',
          variant: 'destructive',
        });
      }
    } finally {
      activeRequest.current = null;
      if (!controller.signal.aborted) setExporting(false);
      controller.abort();
    }
  };

  return (
    <Button onClick={download} disabled={!report || !previousReport || exporting} className="gap-2">
      <Files className="h-4 w-4" />
      {exporting ? 'Menyiapkan Paket PDF…' : 'Ekspor Paket PDF'}
    </Button>
  );
}
