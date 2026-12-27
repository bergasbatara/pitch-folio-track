import type { ReactNode } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import Journals from './Journals';
import { useJournals } from '../hooks/useJournals';
import type { JournalEntry } from '../types';

vi.mock('@/components/layout/MainLayout', () => ({
  MainLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('@/features/onboarding', () => ({
  useCompanyProfile: () => ({ company: { id: 'company' }, error: null }),
}));
vi.mock('@/features/accounts/hooks/useAccounts', () => ({
  useAccounts: () => ({ accounts: [], error: null }),
}));
vi.mock('../hooks/useJournals', () => ({ useJournals: vi.fn() }));

it('shows both sides of an asset journal and keeps drafts out of posted totals', () => {
  const baseEntry = {
    date: '2026-11-27',
    createdAt: '2026-11-27',
    updatedAt: '2026-11-27',
  };
  const entries: JournalEntry[] = [
    {
      ...baseEntry,
      id: 'acquisition',
      source: 'fixed_asset',
      status: 'posted',
      lines: [
        { id: 'asset', accountId: 'asset', account: { id: 'asset', code: '1301', name: 'Aset Tetap' }, debit: 20_000_000, credit: 0 },
        { id: 'cash', accountId: 'cash', account: { id: 'cash', code: '1001', name: 'Kas' }, debit: 0, credit: 20_000_000 },
      ],
    },
    {
      ...baseEntry,
      id: 'draft',
      status: 'draft',
      lines: [
        { id: 'draft-cash', accountId: 'cash', account: { id: 'cash', code: '1001', name: 'Kas' }, debit: 500, credit: 0 },
      ],
    },
  ];
  vi.mocked(useJournals).mockReturnValue({
    entries,
    isLoading: false,
    isMutating: false,
    error: null,
    addEntry: vi.fn(),
    postCash: vi.fn(),
    loadError: null,
    updateEntry: vi.fn(),
    deleteEntry: vi.fn(),
    reverseEntry: vi.fn(),
  });

  render(<Journals />);

  for (const label of ['Total Debit Diposting', 'Total Kredit Diposting']) {
    expect(screen.getByText(label).parentElement).toHaveTextContent('Rp 20.000.000');
  }
  expect(screen.getByText('Total Draf — Debit Rp 500, Kredit Rp 0')).toBeInTheDocument();

  const assetRow = screen.getByRole('row', { name: /Aset Tetap/ });
  expect(within(assetRow).getAllByText('Rp 20.000.000')).toHaveLength(2);
  fireEvent.click(within(assetRow).getByTitle('Lihat'));

  const detail = screen.getByRole('dialog', { name: 'Detail Jurnal' });
  expect(within(detail).getByRole('row', { name: '1301 - Aset Tetap Rp 20.000.000 -' })).toBeInTheDocument();
  expect(within(detail).getByRole('row', { name: '1001 - Kas - Rp 20.000.000' })).toBeInTheDocument();
  expect(within(detail).getByRole('row', { name: 'Total Rp 20.000.000 Rp 20.000.000' })).toBeInTheDocument();
  fireEvent.keyDown(detail, { key: 'Escape' });

  fireEvent.change(screen.getByPlaceholderText('Cari memo atau sumber...'), { target: { value: 'aset tetap' } });
  expect(screen.queryByText('Draf', { exact: true })).not.toBeInTheDocument();
  expect(screen.queryByText(/Total Draf/)).not.toBeInTheDocument();
});
