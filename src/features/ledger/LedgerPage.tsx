import { ExportTable } from '@/features/financial-statements/components/ExportTable';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MainLayout } from '@/components/layout/MainLayout';
import { Input } from '@/components/ui/input';
import { useCompanyProfile } from '@/features/onboarding';
import { useAccounts } from '@/features/accounts/hooks/useAccounts';
import { useJournals } from '@/features/journals/hooks/useJournals';
import { JournalDetailModal } from '@/features/journals/components/JournalDetailModal';
import { getJournalSourceLabel } from '@/features/journals/lib/journalSourceLabel';
import type { JournalEntry } from '@/features/journals/types';
import { formatDateId, todayInputValue } from '@/shared/lib/date';
import { buildLedger, splitBalance } from './ledger';

const amount = (n: number) => n ? n.toLocaleString('id-ID') : '–';
const balance = (n: number) => n ? amount(Math.abs(n)) + (n > 0 ? ' D' : ' K') : '0';
const cell = 'p-3 text-right whitespace-nowrap tabular-nums';
const columns = ['Awal D','Awal K','Mutasi D','Mutasi K','Akhir D','Akhir K'];

export default function LedgerPage({ trial = false }: { trial?: boolean }) {
  const { company, error } = useCompanyProfile();
  return <MainLayout>{company?.id ? <Report key={company.id} companyId={company.id} trial={trial} /> :
    <p role="status">{error || 'Memuat perusahaan…'}</p>}</MainLayout>;
}

function Report({ companyId, trial }: { companyId: string; trial: boolean }) {
  const [params, setParams] = useSearchParams();
  const today = todayInputValue();
  const from = params.get('from') ?? today.slice(0,7) + '-01';
  const to = params.get('to') ?? today;
  const change = (key: string, value: string) => setParams({ ...Object.fromEntries(params), [key]: value }, { replace: true });
  const { accounts, isLoading: loading, error } = useAccounts(companyId);
  const { entries, isLoading, loadError } = useJournals(companyId);
  const [detail, setDetail] = useState<JournalEntry | null>(null);
  const { rows, total, balanced } = useMemo(() => buildLedger(accounts, entries, from, to), [accounts, entries, from, to]);
  const row = rows.find(r => r.account.id === params.get('account')) ?? rows.find(r => r.lines.length) ?? rows[0];
  const invalid = !from || !to || from > to;
  const suspense = rows.find(r => r.account.code === '3999')?.closing;
  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="page-title">{trial ? 'Neraca Saldo' : 'Buku Besar'}</h1>
      {!invalid && !error && !loadError && !loading && !isLoading && row &&
        <ExportTable name={(trial ? 'Neraca_saldo' : 'Buku_besar_' + row.account.code) + '_' + from + '_' + to}
          rows={() => trial ? [
            ['Neraca saldo (Rp)', from, to], ['Akun', ...columns],
            ...rows.map(r => [r.account.code + ' ' + r.account.name, splitBalance(r.opening).debit, splitBalance(r.opening).credit,
              r.debit, r.credit, splitBalance(r.closing).debit, splitBalance(r.closing).credit]),
            ['Total', ...total],
          ] : [
            ['Buku besar (Rp) · ' + row.account.code + ' ' + row.account.name, from, to],
            ['Uraian', 'Tanggal', 'Debit', 'Kredit', 'Saldo (D positif)', 'ID jurnal'],
            ['Saldo awal', '', '', '', row.opening],
            ...row.lines.map(l => [l.memo || l.entry.memo || getJournalSourceLabel(l.entry.source),
              l.entry.date.slice(0,10), l.debit, l.credit, l.balance, l.entry.id]),
            ['Mutasi dan saldo akhir', '', row.debit, row.credit, row.closing],
          ]} />}
      <Link className="text-sm text-primary underline" to={(trial ? '/buku-besar?' : '/neraca-saldo?')+params.toString()}>
        {trial ? 'Buka Buku Besar' : 'Buka Neraca Saldo'}
      </Link>
    </div>
    <div className="flex flex-wrap items-end gap-3 text-sm">
      <label>Dari<Input type="date" value={from} max={to} onChange={e => change('from', e.target.value)} /></label>
      <label>Sampai<Input type="date" min={from} value={to} onChange={e => change('to', e.target.value)} /></label>
      {!trial && <label className="min-w-0 flex-1 basis-60">Akun
        <select className="block h-10 w-full rounded-md border bg-background px-2" value={row?.account.id ?? ''} onChange={e => change('account', e.target.value)}>
          {rows.map(({ account }) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}
        </select></label>}
    </div>
    <p className="text-sm text-muted-foreground">Hanya jurnal yang sudah diposting. Semua angka dalam rupiah. D = debit, K = kredit.</p>
    {invalid || error || loadError ? <p role="alert">{invalid ? 'Periksa rentang tanggal.' : error || loadError}</p> :
      loading || isLoading || !row ? <p role="status">Memuat akun dan jurnal…</p> : trial ? <>
        <p role="status" className={balanced ? 'text-emerald-600' : 'text-destructive'}>
          {balanced ? 'Saldo awal, mutasi, dan saldo akhir seimbang.' : 'Debit dan kredit berbeda. Periksa jurnal sumber.'}
        </p>
        {!!suspense && <p role="alert" className="text-amber-700">Saldo sementara 3999 masih {balance(suspense)}. <Link className="underline" to="/liabilitas-ekuitas">Periksa saldo awal</Link></p>}
        <div className="overflow-x-auto rounded-xl border bg-card" tabIndex={0} role="region" aria-label="Mutasi akun · geser untuk melihat seluruh kolom"><table className="w-full text-sm">
          <thead><tr><th className="p-3 text-left">Akun</th>{columns.map(c => <th className={cell} key={c}>{c}</th>)}</tr></thead>
          <tbody>{rows.map(r => {
            const open = splitBalance(r.opening), close = splitBalance(r.closing);
            return <tr key={r.account.id} className="border-t">
              <td className="min-w-48 p-3"><Link className="text-primary hover:underline" to={'/buku-besar?' + new URLSearchParams({ from, to, account: r.account.id })}>{r.account.code} · {r.account.name}</Link></td>
              {[open.debit,open.credit,r.debit,r.credit,close.debit,close.credit].map((n,i) => <td key={i} className={cell}>{amount(n)}</td>)}
            </tr>;
          })}</tbody>
          <tfoot><tr className="border-t bg-muted font-semibold"><td className="p-3">Total</td>{total.map((v,i) => <td className={cell} key={i}>{amount(v)}</td>)}</tr></tfoot>
        </table></div>
      </> : <div className="overflow-x-auto rounded-xl border bg-card" tabIndex={0} role="region" aria-label="Mutasi akun · geser untuk melihat seluruh kolom"><table className="w-full text-sm">
        <thead><tr><th className="p-3 text-left">Tanggal</th><th className="p-3 text-left">Jurnal</th>{['Debit','Kredit','Saldo'].map(v => <th key={v} className={cell}>{v}</th>)}</tr></thead>
        <tbody>
          <tr className="border-t bg-muted"><td colSpan={4} className="p-3">Saldo awal</td><td className={cell}>{balance(row.opening)}</td></tr>
          {row.lines.map(line => <tr className="border-t" key={line.id}>
            <td className="whitespace-nowrap p-3">{formatDateId(line.entry.date)}</td>
            <td className="min-w-52 p-3"><button className="text-left text-primary hover:underline" onClick={() => setDetail(line.entry)}>{line.entry.memo || getJournalSourceLabel(line.entry.source)}</button>
              {line.memo && line.memo !== line.entry.memo && <p className="text-xs text-muted-foreground">{line.memo}</p>}</td>
            <td className={cell}>{amount(line.debit)}</td><td className={cell}>{amount(line.credit)}</td><td className={cell}>{balance(line.balance)}</td>
          </tr>)}
          {!row.lines.length && <tr><td colSpan={5} className="p-5 text-center">Tidak ada mutasi pada periode ini.</td></tr>}
        </tbody>
        <tfoot><tr className="border-t bg-muted font-semibold"><td colSpan={2} className="p-3">Mutasi dan saldo akhir</td>
          <td className={cell}>{amount(row.debit)}</td><td className={cell}>{amount(row.credit)}</td><td className={cell}>{balance(row.closing)}</td></tr></tfoot>
      </table></div>}
    <JournalDetailModal entry={detail} isOpen={!!detail} onClose={() => setDetail(null)} />
  </div>;
}
