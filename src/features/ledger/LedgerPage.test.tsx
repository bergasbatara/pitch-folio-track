import type { ReactNode } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import LedgerPage from './LedgerPage';

vi.mock('@/components/layout/MainLayout', () => ({ MainLayout: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('@/features/onboarding', () => ({ useCompanyProfile: () => ({ company: { id: 'company' } }) }));
vi.mock('@/features/accounts/hooks/useAccounts', () => ({ useAccounts: () => ({ accounts: [] }) }));
vi.mock('@/features/journals/hooks/useJournals', () => ({ useJournals: () => ({
  entries: [{ id: 'entry', date: '2025-01-03', createdAt: '2025-01-03', status: 'posted', memo: 'Setoran',
    lines: ['1001','3001'].map((code, i) => ({ accountId: code, id: code, account: { code, id: code, name: i ? 'Modal' : 'Kas' },
      debit: i ? 0 : 150000, credit: i ? 150000 : 0 })) }],
}) }));
it('opens the selected ledger with the trial balance dates and source journal', () => {
  render(<MemoryRouter initialEntries={['/neraca-saldo?from=2025-01-01&to=2025-01-31']}><Routes>
    <Route path="/neraca-saldo" element={<LedgerPage trial />} />
    <Route path="/buku-besar" element={<LedgerPage />} />
  </Routes></MemoryRouter>);
  expect(screen.getByRole('status')).toHaveTextContent('seimbang');
  fireEvent.click(screen.getByRole('link', { name: /3001/ }));
  expect(screen.getByRole('combobox')).toHaveValue('3001');
  expect(screen.getByLabelText('Dari')).toHaveValue('2025-01-01');
  expect(screen.getByLabelText('Sampai')).toHaveValue('2025-01-31');
  fireEvent.click(screen.getByRole('button', { name: 'Setoran' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('150.000');
});
