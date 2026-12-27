import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { endOfMonth, parseISO, startOfMonth, subDays, subMonths } from 'date-fns';
import { MainLayout } from '@/components/layout/MainLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCompanyProfile } from '@/features/onboarding';
import type { JournalEntry } from '@/features/journals/types';
import { ExportTable } from '../components/ExportTable';
import { reportDateParam } from '../lib/reportPeriods';
import { policy, reconcile, type Range, type Snapshot } from '../lib/reconcile';
import type { Table } from '../lib/tableExport';

const label = (r: Range) => r.from + ' – ' + r.to;
const amount = (n: number) => Number.isFinite(n) ? 'Rp ' + n.toLocaleString('id-ID') : 'Tidak tersedia';

async function load(companyId: string, ranges: Range[], signal: AbortSignal) {
  const base = (import.meta.env.VITE_API_URL ?? 'http://localhost:3000') + '/companies/' + companyId;
  async function read<T>(path: string): Promise<T> {
    const response = await fetch(base + path, {credentials: 'include', cache: 'no-store', signal});
    if (!response.ok) throw new Error('Laporan tidak tersedia');
    return response.json();
  }
  const [entries, snapshots] = await Promise.all([
    read<JournalEntry[]>('/journals'),
    Promise.all(ranges.map(async ({from,to}) => {
      const before = reportDateParam(subDays(parseISO(from), 1));
      const [report, opening, closing] = await Promise.all([
        read<Snapshot['report']>('/reports/range?from=' + from + '&to=' + to),
        read<Snapshot['opening']>('/reports/balance?asOf=' + before),
        read<Snapshot['closing']>('/reports/balance?asOf=' + to),
      ]);
      return {report,opening,closing};
    })),
  ]);
  return snapshots.map((s,i) => reconcile(s, entries, ranges[i]));
}

export default function Reconciliation() {
  const { company, error } = useCompanyProfile();
  return <MainLayout>{company?.id ? <Comparison key={company.id} id={company.id} name={company.name}/> :
    <p role="status">{error || 'Memuat perusahaan…'}</p>}</MainLayout>;
}

function Comparison({id,name}: {id: string; name: string}) {
  const now = new Date(), last = subMonths(now,1);
  const [ranges,setRanges] = useState([
    { from: reportDateParam(startOfMonth(now)), to: reportDateParam(now) },
    { from: reportDateParam(startOfMonth(last)), to: reportDateParam(endOfMonth(last)) },
  ]);
  const invalid = ranges.some(r => !r.from || !r.to || r.from > r.to);
  const query = useQuery({
    queryKey: ['reconciliation',id,ranges], enabled: !invalid, retry: false,
    queryFn: ({signal}) => load(id, ranges, signal),
  });
  const data = query.data;
  const sections = data ? Object.keys(data[0].statements).map(key => {
    const section = key as keyof typeof data[number]['statements'];
    const prior: Record<string,number> = data[1].statements[section];
    return {section, lines: Object.entries(data[0].statements[section]).map(([title,value]) =>
      [title, Number(value), prior[title]] as const)};
  }) : [];
  function exportRows(): Table {
    const result: Table = [[name], ['Rekonsiliasi dan laporan keuangan (Rp)'], ['Uraian', ...ranges.map(label)]];
    sections.forEach(({section,lines}) => {
      result.push([section]);
      for (const [title,a,b] of lines) result.push([title, ...[a,b].map(v => Number.isFinite(v) ? v : 'Tidak tersedia')]);
    });
    result.push(['Catatan keuangan'], [policy]);
    data?.forEach(({rows},i) => {
      result.push(['Neraca saldo dan buku besar · ' + label(ranges[i])], ['Akun (saldo debit positif)', 'Awal','Debit','Kredit','Akhir']);
      for (const r of rows) result.push([r.account.code + ' ' + r.account.name,r.opening,r.debit,r.credit,r.closing]);
      result.push(['Jurnal sumber'], ['Akun dan keterangan','Tanggal','Debit','Kredit','Saldo','ID jurnal']);
      for (const r of rows) for (const l of r.lines) result.push([r.account.code + ' ' + (l.memo || l.entry.memo || ''),l.entry.date.slice(0,10),l.debit,l.credit,l.balance,l.entry.id]);
    });
    return result;
  }
  return <div className="space-y-5">
    <div className="flex flex-wrap justify-between items-center gap-3">
      <h1 className="text-2xl font-bold">Rekonsiliasi laporan</h1>
      {data && !query.isFetching && !query.isError && <ExportTable rows={exportRows} name={'Laporan_' + ranges[0].from + '_' + ranges[0].to}/>}
    </div>
    <div className="flex flex-wrap items-end gap-4">
      {ranges.map((r,i) => <fieldset key={i} className="min-w-0">
        <legend className="text-sm font-medium">{i ? 'Pembanding' : 'Periode laporan'}</legend>
        <div className="flex flex-wrap gap-2">{(['from','to'] as const).map(k =>
          <label key={k} className="text-xs">{k === 'from' ? 'Dari' : 'Sampai'}
            <Input type="date" value={r[k]} onChange={e => setRanges(ranges.map((item,j) => j === i ? {...item,[k]: e.target.value} : item))}/>
          </label>)}</div>
      </fieldset>)}
      <Button disabled={invalid || query.isFetching} onClick={() => query.refetch()}>Perbarui</Button>
    </div>
    {invalid ? <p role="alert">Periksa rentang tanggal.</p> : query.isError ? <p role="alert">Gagal memuat laporan. Coba perbarui.</p> :
      !data || query.isFetching ? <p role="status">Memeriksa jurnal terposting…</p> : <>
      <div className="grid gap-3 md:grid-cols-2">{data.map(({issues},i) =>
        <div key={i} className="rounded-xl border p-4 bg-card space-y-1">
          <div className="text-sm">{label(ranges[i])}</div>
          <p className={issues ? 'font-semibold text-amber-700' : 'font-semibold text-emerald-700'}>{issues ? issues + ' selisih perlu diperiksa' : 'Semua pemeriksaan sesuai'}</p>
          <details>
            <summary className="cursor-pointer text-sm">Buku besar per akun</summary>
            {data[i].rows.map(r => <Link className="flex justify-between gap-2 py-1 text-sm hover:underline" key={r.account.id}
              to={'/buku-besar?' + new URLSearchParams({...ranges[i],account:r.account.id})}>
              <span>{r.account.code} · {r.account.name}</span>
              <span>{amount(Math.abs(r.closing))} {r.closing < 0 ? 'K' : r.closing > 0 ? 'D' : ''}</span>
            </Link>)}
          </details>
          <Link className="text-primary underline" to={'/neraca-saldo?' + new URLSearchParams(ranges[i])}>Telusuri akun dan jurnal</Link>
        </div>)}</div>
      <div className="rounded-xl border overflow-x-auto bg-card" tabIndex={0} role="region" aria-label="Rekonsiliasi · geser untuk melihat seluruh kolom">
        <table className="w-full text-sm text-right tabular-nums">
          <thead><tr><th className="text-left p-3">Uraian</th>{ranges.map((r,i) => <th className="p-3 whitespace-nowrap" key={i}>{label(r)}</th>)}</tr></thead>
          {sections.map(({section,lines}) => <tbody key={section}>
            <tr><th className="text-left bg-muted p-3" colSpan={3}>{section}</th></tr>
            {lines.map(([title,a,b]) => <tr key={title} className="border-t">
              <td className="text-left p-3 min-w-52">{title}</td>
              {[a,b].map((v,i) => <td key={i} className={'p-3 whitespace-nowrap ' + (section === 'Rekonsiliasi' && v !== 0 ? 'font-bold text-amber-700' : '')}>
                <Link className="hover:underline" to={'/neraca-saldo?' + new URLSearchParams(ranges[i])}>{amount(v)}</Link>
              </td>)}
            </tr>)}
          </tbody>)}
        </table>
      </div>
      <p className="text-sm text-muted-foreground">{policy}</p>
    </>}
  </div>;
}
