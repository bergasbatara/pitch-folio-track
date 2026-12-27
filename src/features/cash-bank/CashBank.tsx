import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowDownLeft, ArrowUpRight, ArrowRightLeft, Wallet } from 'lucide-react';
import { MainLayout } from '@/components/layout/MainLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { useCompanyProfile } from '@/features/onboarding';
import { useAccounts } from '@/features/accounts/hooks/useAccounts';
import { useJournals } from '@/features/journals/hooks/useJournals';
import { JournalDetailModal } from '@/features/journals/components/JournalDetailModal';
import { getJournalSourceLabel } from '@/features/journals/lib/journalSourceLabel';
import type { JournalEntry, CashKind } from '@/features/journals/types';
import { formatDateId, todayInputValue } from '@/shared/lib/date';
import { cashLedger } from './ledger';

const currency = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 });
const money = (amount: number) => currency.format(amount);
const selectClass = 'block w-full rounded-md border bg-background p-2 text-sm h-10';
const actions = [
  { kind: 'cash_in', title: 'Kas masuk', icon: ArrowDownLeft },
  { kind: 'cash_out', title: 'Kas keluar', icon: ArrowUpRight },
  { kind: 'cash_transfer', title: 'Transfer', icon: ArrowRightLeft },
] as const;

export default function CashBank() {
  const { company, error } = useCompanyProfile();
  return <MainLayout>{company?.id ? <Ledger key={company.id} companyId={company.id} /> :
    <p role="status">{error || 'Memuat perusahaan…'}</p>}</MainLayout>;
}

function Ledger({ companyId }: { companyId: string }) {
  const { accounts, isLoading: loadingAccounts, error: accountError } = useAccounts(companyId);
  const { entries, isLoading, isMutating, loadError, postCash, reverseEntry } = useJournals(companyId);
  const { toast } = useToast();
  const cache = useQueryClient();
  const [params, setParams] = useSearchParams();
  const today = todayInputValue();
  const [kind, setKind] = useState<CashKind | null>(params.get('baru') === 'keluar' ? 'cash_out' : null);
  const [selected, setSelected] = useState('');
  const [start, setStart] = useState(today.slice(0, 7) + '-01');
  const [end, setEnd] = useState(today);
  const [search, setSearch] = useState('');
  const [detail, setDetail] = useState<JournalEntry | null>(null);
  const [reversal, setReversal] = useState<JournalEntry | null>(null);
  const [cashId, setCashId] = useState('');
  const [otherId, setOtherId] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today);
  const [memo, setMemo] = useState('');
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [failure, setFailure] = useState('');
  const cash = useMemo(() => accounts.filter(a => a.isCash), [accounts]);
  const activeId = cashId || cash[0]?.id || '';
  const other = accounts.filter(a => kind === 'cash_transfer' ? a.isCash && a.id !== activeId :
    kind === 'cash_in' ? (a.type === 'revenue' && a.code !== '4001') || (a.type === 'equity' && a.code === '3001') :
      a.type === 'expense' && !['5001', '5002', '6001'].includes(a.code));
  const ledger = useMemo(() => cashLedger(entries, new Set(cash.map(a => a.id)), selected, end || today),
    [entries, cash, selected, end, today]);
  const reversed = new Set(entries.filter(e => e.source === 'journal_reversal').map(e => e.sourceId));
  const rows = ledger.rows.filter(row => row.entry.date.slice(0, 10) >= start &&
    [row.entry.memo, row.route, getJournalSourceLabel(row.entry.source)].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  const loadFailure = accountError || loadError;
  const ready = !loadingAccounts && !isLoading && !loadFailure && cash.length > 0;
  const close = () => {
    setKind(null); setReversal(null); setFailure('');
    if (params.has('baru')) setParams({}, { replace: true });
  };
  const save = async () => {
    if (isMutating) return;
    setFailure('');
    try {
      if (reversal) await reverseEntry(reversal.id);
      else if (kind) {
        await postCash({ kind, cashAccountId: activeId, otherAccountId: otherId, amount: Number(amount), date, memo, requestId });
      } else return;
      void cache.invalidateQueries({ queryKey: ['dashboard-ledger', companyId] });
      setStart(''); setEnd(today); setSelected(''); setSearch('');
      toast({ title: reversal ? 'Pembalikan tercatat' : 'Transaksi dan jurnal tersimpan' });
      close();
    } catch (err) { setFailure(err instanceof Error ? err.message : 'Transaksi gagal'); }
  };
  return <div className="space-y-6">
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div><h1 className="page-title">Kas &amp; Bank</h1><p className="text-sm text-muted-foreground">Saldo dan mutasi dari jurnal yang sudah diposting.</p></div>
      <div className="flex flex-wrap gap-2">{actions.map(({ kind: action, title, icon: Icon }) =>
        <Button key={action} disabled={!ready || isMutating} variant={action === 'cash_in' ? 'default' : 'outline'} onClick={() => {
          setCashId(selected); setOtherId(''); setMemo(''); setDate(today); setAmount('');
          setRequestId(crypto.randomUUID()); setFailure(''); setKind(action);
        }}><Icon className="mr-1 h-4 w-4" />{title}</Button>)}</div>
    </header>
    {loadFailure ? <p role="alert" className="text-destructive">{loadFailure}</p> : !ready ? <p role="status">Memuat saldo…</p> : <>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span>Saldo per {formatDateId(end || today)}</span>
        <Link className="text-primary underline" to="/akun">Kelola akun</Link>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <button aria-pressed={!selected} className="rounded-xl bg-primary p-5 text-left text-primary-foreground" onClick={() => setSelected('')}>
          <span className="flex items-center gap-2 text-sm"><Wallet className="h-4 w-4" />Semua kas dan bank</span>
          <strong className="mt-2 block text-xl">{money([...ledger.balances.values()].reduce((a,b) => a+b, 0))}</strong>
        </button>
        {cash.map(a => <button key={a.id} aria-pressed={selected === a.id} onClick={() => setSelected(selected === a.id ? '' : a.id)}
          className="rounded-xl border bg-card p-5 text-left aria-pressed:ring-2 aria-pressed:ring-primary">
          <span className="text-sm text-muted-foreground">{a.code} · {a.name}</span>
          <strong className="mt-2 block text-xl">{money(ledger.balances.get(a.id) ?? 0)}</strong>
        </button>)}
      </div>
      <section className="space-y-4 rounded-xl border bg-card p-4">
        <h2 className="font-semibold">Mutasi · {cash.find(a => a.id === selected)?.name ?? 'Semua akun'}</h2>
        <div className="grid gap-3 text-sm sm:grid-cols-[1fr_auto_auto]">
          <label>Cari transaksi<Input value={search} placeholder="Nomor, keterangan, atau akun" onChange={e => setSearch(e.target.value)} /></label>
          <label>Dari<Input type="date" value={start} max={end || today} onChange={e => setStart(e.target.value)} /></label>
          <label>Sampai<Input type="date" value={end} min={start} max={today} onChange={e => setEnd(e.target.value)} /></label>
        </div>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Kas dan bank · geser untuk melihat seluruh kolom"><table className="w-full text-left text-sm">
          <thead className="text-muted-foreground"><tr>{['Tanggal', 'Transaksi', 'Mutasi', 'Saldo', ''].map((title, i) =>
            <th key={title} className={'p-2 font-medium ' + (i >= 2 ? 'text-right' : '')}>{title}</th>)}</tr></thead>
          <tbody>{rows.map(({ entry, route, running, amount: value, transfer, net }) =>
            <tr key={entry.id} className="border-t">
              <td className="whitespace-nowrap p-2">{formatDateId(entry.date)}</td>
              <td className="min-w-48 p-2"><button className="text-left font-medium text-primary hover:underline" onClick={() => setDetail(entry)}>
                {entry.memo || getJournalSourceLabel(entry.source)}</button>
                <p className="text-xs text-muted-foreground">{route}{reversed.has(entry.id) && ' · Sudah dibalik'}</p></td>
              <td className={'whitespace-nowrap p-2 text-right tabular-nums ' + (net > 0 ? 'text-emerald-600' : net < 0 ? 'text-destructive' : '')}>
                {transfer && !selected ? 'Transfer ' : net > 0 ? '+' : net < 0 ? '−' : ''}{money(value)}</td>
              <td className="whitespace-nowrap p-2 text-right tabular-nums">{money(running)}</td>
              <td>{actions.some(a => a.kind === entry.source) && !reversed.has(entry.id) &&
                <Button size="sm" variant="ghost" onClick={() => setReversal(entry)}>Balikkan</Button>}</td>
            </tr>)}</tbody>
        </table></div>
        {!rows.length && <p className="py-5 text-center text-sm text-muted-foreground">Tidak ada mutasi yang sesuai.</p>}
      </section>
    </>}
    <JournalDetailModal isOpen={!!detail} entry={detail} onClose={() => setDetail(null)} />
    <Dialog open={!!kind || !!reversal} onOpenChange={open => { if (!open && !isMutating) close(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>{reversal ? 'Balikkan transaksi?' : actions.find(a => a.kind === kind)?.title}</DialogTitle>
          <DialogDescription>{reversal ? 'Jurnal pembalik akan dicatat hari ini. Transaksi asli tetap tersimpan.' :
            kind === 'cash_transfer' ? 'Catat perpindahan dana antar akun. Tidak ada dana yang dikirim melalui aplikasi.' :
            'Untuk transaksi di luar penjualan, pembelian, dan pelunasan tagihan.'}</DialogDescription></DialogHeader>
        <form className="space-y-4 text-sm" onSubmit={e => { e.preventDefault(); void save(); }}>
          {reversal ? <p>{reversal.memo} · {money(reversal.lines.reduce((sum,l) => sum+l.debit, 0))}</p> : <>
            <label className="block">Tanggal<Input required type="date" max={today} value={date} onChange={e => setDate(e.target.value)} /></label>
            <label className="block">{kind === 'cash_in' ? 'Masuk ke' : 'Dari akun'}
              <select required className={selectClass} value={activeId} onChange={e => { setCashId(e.target.value); setOtherId(''); }}>
                {cash.map(a => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></label>
            <label className="block">{kind === 'cash_in' ? 'Sumber dana' : kind === 'cash_out' ? 'Akun beban' : 'Ke akun'}
              <select required className={selectClass} value={otherId} onChange={e => setOtherId(e.target.value)}>
                <option value="">Pilih akun</option>{other.map(a => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></label>
            <label className="block">Jumlah (Rp)<Input required type="number" min="1" max="2147483647" step="1" value={amount} onChange={e => setAmount(e.target.value)} /></label>
            <label className="block">Keterangan<Input required maxLength={250} value={memo} onChange={e => setMemo(e.target.value)} /></label>
          </>}
          {failure && <p role="alert" className="text-destructive">{failure}</p>}
          <div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={isMutating} onClick={close}>Batal</Button>
            <Button disabled={isMutating || !ready || (!reversal && (!memo.trim() || !otherId))}>{reversal ? 'Balikkan sekarang' : 'Simpan transaksi'}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  </div>;
}
