import { type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import Reconciliation from './Reconciliation';
import FinancialRatios from '@/features/premium-features/pages/FinancialRatios';
import { EMPTY_BALANCE } from '../lib/statementValues';

vi.mock('@/components/layout/MainLayout', () => ({ MainLayout: ({children}: {children: ReactNode}) => <>{children}</> }));
vi.mock('@/features/onboarding', () => ({ useCompanyProfile: () => ({company:{id:'co',name:'Uji'}}) }));
afterEach(() => vi.unstubAllGlobals());

function mount(page: ReactNode) {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{page}</MemoryRouter></QueryClientProvider>);
}

it('compares two periods, links ledger dates and hides exports for invalid dates', async () => {
  vi.stubGlobal('fetch',vi.fn(async (url:string) => ({ok:true, json: async () =>
    url.endsWith('/journals') ? [] : url.includes('/balance?') ?
      {categories: EMPTY_BALANCE,accounts:[{id:'a',code:'1001',name:'Kas',type:'asset'}]} :
      {accounts:[],totals:{revenue:0,expense:0,netCash:0,netProfit:0,inventoryPurchases:0}},
  })));
  mount(<Reconciliation/>);
  expect(await screen.findAllByText('Semua pemeriksaan sesuai')).toHaveLength(2);
  const from = screen.getAllByLabelText('Dari')[0] as HTMLInputElement;
  expect(screen.getAllByText('1001 · Kas')[0].closest('a')?.getAttribute('href')).toContain('/buku-besar?from='+from.value);
  expect(screen.getByText('Excel')).toBeEnabled();
  fireEvent.change(from,{target:{value:''}});
  expect(screen.getByRole('alert')).toHaveTextContent('Periksa rentang');
  expect(screen.queryByText('Excel')).toBeNull();
});

it('explains unavailable ratios for both periods', async () => {
  vi.stubGlobal('fetch',vi.fn(async (url:string) => {
    const params = new URL(url).searchParams;
    return {ok:true,json:async () => ({
      from:params.get('from'),to:params.get('to'),inputs:new Proxy({}, {get:()=>0}),
      liquidity:{currentRatioPct:null},debtManagement:{},profitability:{},
    })};
  }));
  mount(<FinancialRatios/>);
  expect((await screen.findAllByText(/Penyebut nol atau negatif/)).length).toBeGreaterThan(0);
  expect(screen.getByText('CSV')).toBeEnabled();
});
