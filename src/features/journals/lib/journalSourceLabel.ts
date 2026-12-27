const SOURCE_LABELS: Record<string, string> = {
  cash_in: 'Kas masuk',
  cash_out: 'Kas keluar',
  cash_transfer: 'Transfer',
  sale_cost: 'HPP penjualan',
  sale_cost_reversal: 'Pembalikan HPP',
  stock_gain: 'Selisih stok lebih',
  stock_loss: 'Selisih stok kurang',
  opening_product: 'Stok awal',
  sale: 'Penjualan',
  purchase: 'Pembelian',
  fixed_asset: 'Aset Tetap',
  receivable: 'Piutang',
  receivable_payment: 'Pembayaran Piutang',
  payable: 'Utang',
  payable_payment: 'Pembayaran Utang',
  depreciation: 'Penyusutan',
  tax: 'Pajak',
  tax_settlement: 'Pembayaran Pajak',
  opening_balance_item_le: 'Saldo Awal Liabilitas dan Ekuitas',
  journal_reversal: 'Pembalikan',
};

export function getJournalSourceLabel(source?: string) {
  return source ? SOURCE_LABELS[source] ?? 'Operasional' : 'Penyesuaian';
}
