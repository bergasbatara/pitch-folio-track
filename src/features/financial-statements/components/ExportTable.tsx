import { Button } from '@/components/ui/button';
import type { Table } from '../lib/tableExport';
import { useState } from 'react';

export function ExportTable({ rows, name }: { rows: () => Table; name: string }) {
  const [failed, setFailed] = useState(false);
  return <div className="flex flex-wrap items-center gap-2">
    {(['PDF','Excel','CSV'] as const).map(format =>
      <Button key={format} variant="outline" size="sm" onClick={async () => {
        setFailed(false);
        try {
          const {exportTable} = await import('../lib/tableExport');
          await exportTable(rows(), name, format);
        } catch { setFailed(true); }
      }}>{format}</Button>)}
    {failed && <span role="alert">Ekspor gagal. Coba lagi.</span>}
  </div>;
}
