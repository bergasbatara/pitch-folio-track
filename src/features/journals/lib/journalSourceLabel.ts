const SOURCE_LABELS: Record<string, string> = {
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
