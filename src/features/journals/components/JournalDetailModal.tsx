import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { JournalEntry } from '../types';
import { getDisplayTotals } from '../lib/journalDisplayTotals';
import { getJournalSourceLabel } from '../lib/journalSourceLabel';

interface JournalDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  entry: JournalEntry | null;
}

export function JournalDetailModal({ isOpen, onClose, entry }: JournalDetailModalProps) {
  if (!entry) return null;

  const { totalDebit, totalCredit } = getDisplayTotals(entry);
  const fmt = (v: number) => v > 0 ? `Rp ${v.toLocaleString('id-ID')}` : '-';

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-[600px] bg-card border-border">
        <DialogHeader>
          <DialogTitle className="text-foreground">Detail Jurnal</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex gap-4 text-sm">
            <div><span className="text-muted-foreground">Tanggal:</span> {new Date(entry.date).toLocaleDateString('id-ID')}</div>
            <Badge variant="secondary">{getJournalSourceLabel(entry.source)}</Badge>
            {entry.status === 'draft' && <Badge variant="outline">Draf</Badge>}
          </div>
          {entry.memo && <p className="text-sm text-muted-foreground">{entry.memo}</p>}

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Akun</TableHead>
                <TableHead className="text-right">Debit</TableHead>
                <TableHead className="text-right">Kredit</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entry.lines.map((line) => (
                <TableRow key={line.id}>
                  <TableCell>{line.account.code} - {line.account.name}</TableCell>
                  <TableCell className="text-right">{fmt(line.debit)}</TableCell>
                  <TableCell className="text-right">{fmt(line.credit)}</TableCell>
                </TableRow>
              ))}
              <TableRow className="font-bold">
                <TableCell>Total</TableCell>
                <TableCell className="text-right">Rp {totalDebit.toLocaleString('id-ID')}</TableCell>
                <TableCell className="text-right">Rp {totalCredit.toLocaleString('id-ID')}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </DialogContent>
    </Dialog>
  );
}
