import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import BalanceSheet from './BalanceSheet';
import CashFlow from './CashFlow';

const { pdfText, pdfSave } = vi.hoisted(() => ({ pdfText: vi.fn(), pdfSave: vi.fn() }));

vi.mock('@/components/layout/MainLayout', () => ({
  MainLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('@/features/onboarding', () => ({
  useCompanyProfile: () => ({ company: { id: 'company', name: 'Perusahaan Uji' }, error: null }),
}));
vi.mock('jspdf', () => ({
  default: class {
    text = pdfText;
    save = pdfSave;
    setFontSize = vi.fn();
    setFont = vi.fn();
    setDrawColor = vi.fn();
    setLineWidth = vi.fn();
    line = vi.fn();
    splitTextToSize = vi.fn((text: string) => [text]);
  },
}));

beforeAll(() => {
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
});

afterAll(() => {
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.each([
  { Report: CashFlow, annualDates: ['/range?from=2024-01-01&to=2024-12-31', '/range?from=2023-01-01&to=2023-12-31', '/balance?asOf=2022-12-31'], filename: 'Arus_Kas_2024-01-01_2024-12-31.pdf' },
  { Report: BalanceSheet, annualDates: ['/balance?asOf=2024-12-31', '/balance?asOf=2023-12-31'], filename: 'Laporan_Neraca_2024-12-31.pdf' },
])('loads and exports the selected annual dates for $filename', async ({ Report, annualDates, filename }) => {
  const fetchReport = vi.fn(async () => ({
    ok: true,
    json: async () => ({ accounts: [], totals: {}, categories: { cash: 1000, totalAssets: 1000, totalLiabilities: 0, totalEquity: 1000 } }),
  }));
  vi.stubGlobal('fetch', fetchReport);

  render(<Report />);
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Jenis periode laporan' }), { key: 'ArrowDown' });
  fireEvent.keyDown(await screen.findByRole('option', { name: 'Tahunan' }), { key: 'Enter' });

  const input = screen.getByRole('spinbutton', { name: 'Tahun laporan' });
  fireEvent.change(input, { target: { value: '2024' } });
  fireEvent.click(screen.getByRole('button', { name: 'Terapkan' }));

  const exportButton = screen.getByRole('button', { name: 'Ekspor PDF' });
  await waitFor(() => {
    for (const dates of annualDates) {
      expect(fetchReport).toHaveBeenCalledWith(expect.stringContaining(dates), expect.anything());
    }
    expect(exportButton).toBeEnabled();
  });
  fireEvent.click(exportButton);
  expect(pdfSave).toHaveBeenCalledWith(filename);
  expect(pdfText.mock.calls.some(([heading]) => heading.includes('31 Des 2024'))).toBe(true);
});

it('shows the true liabilities and equity totals, the difference, and fixed-asset details in Neraca and its PDF', async () => {
  const categories = {
    totalAssets: 500_000,
    totalLiabilities: 1_000_000,
    totalEquity: 9_500_000,
    fixedAssetsGross: 20_000_000,
    accumulatedDepreciation: 1_000_000,
    fixedAssetsNet: 19_000_000,
  };
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ categories, openingBalanceSuspense: 10_000_000 }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        categories: { ...categories, totalAssets: 4_000_000, totalLiabilities: 2_000_000, totalEquity: 3_000_000 },
      }),
    }));

  render(<BalanceSheet />);
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Neraca tidak seimbang');
  expect(alert).toHaveTextContent(/Saldo Awal Sementara \(3999\) Rp\s?10\.000\.000 debit/);
  expect(screen.getByText('Total Liabilitas dan Ekuitas', { exact: true }).parentElement).toHaveTextContent(/Rp\s?10\.500\.000/);
  expect(screen.getByText('Nilai Buku Aset Tetap').parentElement).toHaveTextContent(/Rp\s?19\.000\.000/);

  fireEvent.click(screen.getByRole('button', { name: 'Ekspor PDF' }));
  const totalRow = pdfText.mock.calls.findIndex(([label]) => label === 'Total Liabilitas dan Ekuitas');
  expect(totalRow).toBeGreaterThanOrEqual(0);
  expect(pdfText.mock.calls.slice(totalRow, totalRow + 3).map(([text]) => text)).toEqual([
    'Total Liabilitas dan Ekuitas', '10.500.000', '5.000.000',
  ]);
  const differenceRow = pdfText.mock.calls.findIndex(([label]) => typeof label === 'string' && label.startsWith('Selisih Neraca'));
  expect(differenceRow).toBeGreaterThan(totalRow);
  expect(pdfText.mock.calls.slice(differenceRow + 1, differenceRow + 3).map(([text]) => text)).toEqual([
    '-10.000.000', '-1.000.000',
  ]);
});
