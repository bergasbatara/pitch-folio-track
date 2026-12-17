import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { fetchJson } from '../hooks/useFixedAssets';

type Preview = { version: string; items: { sourceId: string; name: string; amount: number }[]; total: number };
const money = (value: number) => 'Rp' + value.toLocaleString('id-ID');

export function DepreciationDialog({ companyId, refresh }: { companyId: string; refresh: () => Promise<void> }) {
  const today = new Date();
  const lastMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)).toISOString().slice(0, 7);
  const [month, setMonth] = useState(lastMonth);
  const [open, setOpen] = useState(false);
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState('');
  const { toast } = useToast();
  const cache = useQueryClient();
  const path = '/companies/' + companyId + '/fixed-assets/monthly-depreciation';
  const preview = useQuery({
    queryKey: ['depreciation', companyId, month], enabled: open && !!month, retry: false,
    queryFn: () => fetchJson<Preview>(path + '?month=' + encodeURIComponent(month), { method: 'GET' }),
  });
  const post = async () => {
    if (!preview.data?.items.length || posting) return;
    setPosting(true);
    try {
      const result = await fetchJson<Preview>(path, { method: 'POST', body: JSON.stringify({ month, version: preview.data.version }) });
      toast({ title: result.items.length ? 'Penyusutan diposting' : 'Sudah diposting', description: month + ' · ' + money(result.total) });
      setOpen(false);
      void cache.invalidateQueries({ queryKey: ['dashboard-ledger', companyId] });
      void refresh().catch(() => undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memposting penyusutan');
      void preview.refetch();
    } finally { setPosting(false); }
  };
  return <>
    <Button variant="outline" onClick={() => { setOpen(true); setError(''); }}>Penyusutan bulanan</Button>
    <Dialog open={open} onOpenChange={value => { if (!posting) setOpen(value); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>Posting penyusutan bulanan</DialogTitle>
          <DialogDescription>Metode garis lurus mulai bulan perolehan. Jurnal akhir bulan mendebit 6001 dan mengkredit 1401. Aset yang sudah diposting dilewati.</DialogDescription>
        </DialogHeader>
        <label>Bulan<Input type="month" value={month} disabled={posting} onChange={e => { setMonth(e.target.value); setError(''); }} /></label>
        {preview.isFetching ? <p>Memuat pratinjau…</p> : preview.error ? <p role="alert">{preview.error.message}</p> :
          preview.data && <div className="space-y-2 text-sm">
            {!preview.data.items.length && <p>Tidak ada penyusutan baru untuk bulan ini.</p>}
            {preview.data.items.map(item => <div key={item.sourceId} className="flex justify-between gap-3"><span>{item.name}</span><span>{money(item.amount)}</span></div>)}
            <div className="flex justify-between border-t pt-3 font-semibold"><span>Total</span>{money(preview.data.total)}</div>
          </div>}
        {error && <p role="alert" className="text-destructive">{error}</p>}
        <div className="flex justify-end gap-2"><Button variant="outline" disabled={posting} onClick={() => setOpen(false)}>Batal</Button>
          <Button onClick={post} disabled={posting || preview.isFetching || !!preview.error || !month || !preview.data?.items.length}>Posting penyusutan</Button></div>
      </DialogContent>
    </Dialog>
  </>;
}
