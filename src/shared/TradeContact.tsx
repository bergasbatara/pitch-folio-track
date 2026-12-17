import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type Props = {
  kind: 'customer' | 'supplier';
  contacts: { id: string; name: string; email?: string; phone?: string }[];
  selected?: string | null;
  credit: boolean;
  date: string;
  dueDate?: string;
  onSelect: (id: string) => void;
  onDeadline: (date: string) => void;
};

export function TradeContact({ kind, contacts, selected, credit, date, dueDate, onSelect, onDeadline }: Props) {
  const label = kind === 'customer' ? 'Pelanggan' : 'Pemasok';
  return (
    <div className="space-y-3">
      <Label htmlFor={kind}>{label}{credit ? ' *' : ' (opsional)'}</Label>
      <select id={kind} className="h-10 w-full rounded-md border bg-background px-3 text-sm"
        value={selected ?? ''} required={credit} onChange={e => onSelect(e.target.value)}>
        <option value="">{credit ? 'Pilih ' + label.toLowerCase() : 'Tanpa kontak'}</option>
        {contacts.map(contact => <option key={contact.id} value={contact.id}>
          {[contact.name, contact.email || contact.phone].filter(Boolean).join(' · ')}
        </option>)}
      </select>
      {!contacts.length && <a className="block text-sm text-primary underline" href={kind === 'customer' ? '/pelanggan' : '/supplier'}>Tambah {label.toLowerCase()}</a>}
      {credit && <div className="space-y-2">
        <Label htmlFor="dueDate">Jatuh tempo</Label>
        <Input id="dueDate" type="date" min={date} required value={dueDate ?? date} onChange={e => onDeadline(e.target.value)} />
      </div>}
    </div>
  );
}
