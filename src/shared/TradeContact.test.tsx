import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AddSaleModal } from '@/features/sales/components/AddSaleModal';
import { AddPurchaseModal } from '@/features/purchases/components/AddPurchaseModal';

const products = [{ id: 'p', code: 'K01', name: 'Kopi', price: 150000, buyPrice: 80000,
  stock: 3, createdAt: new Date(), updatedAt: new Date() }];
const contacts = [{ id: 'c', name: 'Ayu' }];
const change = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
afterEach(cleanup);

it('requires a customer for credit sales and submits the selected product and deadline', async () => {
  const submit = vi.fn();
  render(<AddSaleModal isOpen onClose={vi.fn()} onSubmit={submit} products={products} customers={contacts} busy={false} taxCodes={[]} />);
  change(/Kode Produk/, 'K01');
  const save = screen.getByRole('button', { name: 'Catat Penjualan' });
  expect(save).toBeDisabled();
  change(/Pelanggan/, 'c');
  change(/Jatuh tempo/, '2099-01-01');
  await act(async () => { fireEvent.click(save); });
  expect(submit).toHaveBeenCalledWith(expect.objectContaining({ productId: 'p', customerId: 'c', pricePerUnit: 150000, dueDate: '2099-01-01' }));
});

it('prefills purchase cost and submits the supplier ID for a stock purchase', async () => {
  const submit = vi.fn();
  render(<AddPurchaseModal open onOpenChange={vi.fn()} onAddPurchase={submit} products={products} suppliers={contacts} busy={false} taxCodes={[]} />);
  change(/^Produk$/, 'p');
  change(/Jumlah/, '2');
  const save = screen.getByRole('button', { name: 'Tambah Pembelian' });
  expect(save).toBeDisabled();
  change(/Pemasok/, 'c');
  await act(async () => { fireEvent.click(save); });
  expect(submit).toHaveBeenCalledWith(expect.objectContaining({ productId: 'p', supplierId: 'c', unitCost: 80000, itemName: 'Kopi' }));
});
