import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { id } from 'date-fns/locale';
import { CalendarIcon } from 'lucide-react';
import { REPORT_PERIOD_LABELS, type ReportPeriod } from '../lib/reportPeriods';

export const STANDARD_PERIODS = ['daily', 'weekly', 'monthly', 'yearly'] as const;
export const MONTHLY_AND_YEARLY = ['monthly', 'yearly'] as const;

export function ReportPeriodControls<T extends ReportPeriod>({
  date, period, periods, label, onDateChange, onPeriodChange,
}: {
  date: Date;
  period: T;
  periods: readonly T[];
  label: string;
  onDateChange: (date: Date) => void;
  onPeriodChange: (period: T) => void;
}) {
  return (
    <>
      <Select value={period} onValueChange={(value) => onPeriodChange(value as T)}>
        <SelectTrigger className="w-auto" aria-label="Jenis periode laporan"><SelectValue /></SelectTrigger>
        <SelectContent>
          {periods.map((option) => (
            <SelectItem key={option} value={option}>{REPORT_PERIOD_LABELS[option]}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      {period === 'yearly' ? (
        <form
          key={date.getFullYear()}
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const year = Number(new FormData(event.currentTarget).get('tahun'));
            onDateChange(new Date(year, 0, 1));
          }}
        >
          <Input type="number" name="tahun" aria-label="Tahun laporan" className="w-24"
            min={1000} max={new Date().getFullYear()} step={1} required defaultValue={date.getFullYear()} />
          <Button type="submit" variant="outline">Terapkan</Button>
        </form>
      ) : (
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline"><CalendarIcon className="mr-2 h-4 w-4" />{label}</Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="end">
            <Calendar mode="single" locale={id} selected={date} defaultMonth={date}
              onSelect={(value) => value && onDateChange(value)} initialFocus />
          </PopoverContent>
        </Popover>
      )}
    </>
  );
}
