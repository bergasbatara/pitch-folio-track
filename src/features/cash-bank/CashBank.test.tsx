import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import CashBank from './CashBank';

const postCash = vi.hoisted(() => vi.fn());
vi.mock('@/components/layout/MainLayout', () => ({ MainLayout: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('@/features/onboarding', () => ({ useCompanyProfile: () => ({ company: { id: 'co' } }) }));
vi.mock('@/features/journals/hooks/useJournals', () => ({ useJournals: () => ({ entries: [], postCash }) }));
vi.mock('@/features/accounts/hooks/useAccounts', () => ({ useAccounts: () => ({ accounts: [
  { id: 'cash', code: '1001', name: 'Kas', type: 'asset', isCash: true },
  { id: 'bank', code: '1002', name: 'Rekening Bank', type: 'asset', isCash: true },
  { id: 'salary', code: '6002', name: 'Gaji', type: 'expense' },
  { id: 'cogs', code: '5002', name: 'HPP', type: 'expense' },
  { id: 'capital', code: '3001', name: 'Modal', type: 'equity' },
] }) }));
afterEach(() => { cleanup(); postCash.mockReset(); });

it.each([
  ['Kas keluar', 'cash_out', 'salary'],
  ['Kas masuk', 'cash_in', 'capital'],
  ['Transfer', 'cash_transfer', 'bank'],
])('submits %s using only valid counter-accounts', async (label, kind, otherAccountId) => {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><CashBank /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole('button', { name: label }));
  const form = within(screen.getByRole('dialog'));
  const other = form.getAllByRole('combobox')[1] as HTMLSelectElement;
  expect(Array.from(other.options, option => option.value)).toEqual(['', otherAccountId]);
  fireEvent.change(other, { target: { value: otherAccountId } });
  fireEvent.change(form.getByRole('spinbutton'), { target: { value: '50000' } });
  fireEvent.change(form.getByLabelText('Keterangan'), { target: { value: 'Test' } });
  fireEvent.click(form.getByRole('button', { name: 'Simpan transaksi' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(postCash).toHaveBeenCalledWith(expect.objectContaining({ amount: 50000, kind, otherAccountId, cashAccountId: 'cash' }));
});
