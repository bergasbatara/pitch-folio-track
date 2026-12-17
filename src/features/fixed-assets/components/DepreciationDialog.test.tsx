import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DepreciationDialog } from './DepreciationDialog';

const api = vi.hoisted(() => vi.fn());
vi.mock('../hooks/useFixedAssets', () => ({ fetchJson: api }));

it('previews the month and posts only the confirmed version', async () => {
  const refresh = vi.fn().mockResolvedValue(undefined);
  api.mockResolvedValue({ version: 'verified', items: [{ name: 'Motor', amount: 100000, sourceId: 'asset' }], total: 100000 });
  render(<QueryClientProvider client={new QueryClient()}><DepreciationDialog companyId="co" refresh={refresh} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'Penyusutan bulanan' }));
  expect(await screen.findByText('Motor')).toBeInTheDocument();
  expect(api).toHaveBeenCalledTimes(1);
  const month = (screen.getByLabelText('Bulan') as HTMLInputElement).value;
  fireEvent.click(screen.getByRole('button', { name: 'Posting penyusutan' }));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(api).toHaveBeenLastCalledWith('/companies/co/fixed-assets/monthly-depreciation', {
    method: 'POST', body: JSON.stringify({ month, version: 'verified' }),
  });
});
