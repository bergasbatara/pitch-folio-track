import {
  endOfMonth, endOfWeek, endOfYear, format, startOfMonth, startOfWeek, startOfYear,
  subDays, subMonths, subWeeks, subYears,
} from 'date-fns';
import { id } from 'date-fns/locale';

export type ReportPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'yearToMonth';
type DateRange = { start: Date; end: Date };

export const REPORT_PERIOD_LABELS: Record<ReportPeriod, string> = {
  daily: 'Harian',
  weekly: 'Mingguan',
  monthly: 'Bulanan',
  yearly: 'Tahunan',
  yearToMonth: 'Awal Tahun hingga Bulan Terpilih',
};

export const formatReportDate = (date: Date) => format(date, 'd MMM yyyy', { locale: id });
export const reportDateParam = (date: Date) => format(date, 'yyyy-MM-dd');
export const formatReportRange = ({ start, end }: DateRange) =>
  reportDateParam(start) === reportDateParam(end)
    ? formatReportDate(end)
    : `${formatReportDate(start)} – ${formatReportDate(end)}`;

export function getReportPeriods(date: Date, period: ReportPeriod, today = new Date()) {
  switch (period) {
    case 'daily': {
      const previous = subDays(date, 1);
      return { current: { start: date, end: date }, previous: { start: previous, end: previous } };
    }
    case 'weekly': {
      const start = startOfWeek(date, { weekStartsOn: 1 });
      const end = endOfWeek(date, { weekStartsOn: 1 });
      return { current: { start, end }, previous: { start: subWeeks(start, 1), end: subWeeks(end, 1) } };
    }
    case 'monthly': {
      const previous = subMonths(date, 1);
      return {
        current: { start: startOfMonth(date), end: endOfMonth(date) },
        previous: { start: startOfMonth(previous), end: endOfMonth(previous) },
      };
    }
    case 'yearToMonth': {
      const previous = subYears(date, 1);
      return {
        current: { start: startOfYear(date), end: endOfMonth(date) },
        previous: { start: startOfYear(previous), end: endOfMonth(previous) },
      };
    }
    case 'yearly': {
      const previous = subYears(date, 1);
      const yearToDate = date.getFullYear() === today.getFullYear();
      return {
        current: { start: startOfYear(date), end: yearToDate ? today : endOfYear(date) },
        previous: { start: startOfYear(previous), end: yearToDate ? subYears(today, 1) : endOfYear(previous) },
      };
    }
  }
}

export function getBalanceDates(date: Date, annual: boolean, today = new Date()) {
  if (!annual) return { current: date, previous: subMonths(date, 1) };
  const { current, previous } = getReportPeriods(date, 'yearly', today);
  return { current: current.end, previous: previous.end };
}

export function formatReportPeriod(range: DateRange, period: ReportPeriod) {
  if (period === 'yearly') {
    const year = format(range.start, 'yyyy');
    return reportDateParam(range.end) === reportDateParam(endOfYear(range.start))
      ? year
      : `${year} s.d. ${format(range.end, 'd MMM', { locale: id })}`;
  }
  if (period === 'monthly' || period === 'yearToMonth') return format(range.end, 'MMMM yyyy', { locale: id });
  return formatReportRange(range);
}
