import { describe, expect, it } from 'vitest';
import { getBalanceDates, getReportPeriods, reportDateParam } from './reportPeriods';

const dates = (range: { start: Date; end: Date }) => [reportDateParam(range.start), reportDateParam(range.end)];

describe('report periods', () => {
  it('compares full calendar years without losing December 31 or shifting for a leap year', () => {
    const { current, previous } = getReportPeriods(new Date(2024, 5, 12), 'yearly', new Date(2026, 11, 9));
    expect(dates(current)).toEqual(['2024-01-01', '2024-12-31']);
    expect(dates(previous)).toEqual(['2023-01-01', '2023-12-31']);
  });

  it('compares the current year to the corresponding prior-year cutoff', () => {
    const today = new Date(2024, 1, 29);
    const { current, previous } = getReportPeriods(new Date(2024, 0, 1), 'yearly', today);
    expect(dates(current)).toEqual(['2024-01-01', '2024-02-29']);
    expect(dates(previous)).toEqual(['2023-01-01', '2023-02-28']);
  });

  it('uses whole months for monthly comparisons', () => {
    const { previous } = getReportPeriods(new Date(2024, 2, 31), 'monthly');
    expect(dates(previous)).toEqual(['2024-02-01', '2024-02-29']);
  });

  it('uses end-of-year snapshots for Neraca and retains the as-of date for date selection', () => {
    const selected = new Date(2024, 5, 11);
    const today = new Date(2026, 11, 9);
    const annual = getBalanceDates(selected, true, today);
    const daily = getBalanceDates(selected, false, today);
    expect([annual.current, annual.previous].map(reportDateParam)).toEqual(['2024-12-31', '2023-12-31']);
    expect([daily.current, daily.previous].map(reportDateParam)).toEqual(['2024-06-11', '2024-05-11']);
  });
});
