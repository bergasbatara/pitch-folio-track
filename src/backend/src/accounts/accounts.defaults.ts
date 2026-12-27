export const DEFAULT_ACCOUNT_CODES = {
  bank: "1002",
  otherIncome: "4002",
  transport: "6006",
  internet: "6007",
  outputVat: "2102",
  salary: "6002",
  rent: "6003",
  utilities: "6004",
  administration: "6005",
  capital: "3001",
  cogs: "5002",
  cash: "1001",
  receivable: "1101",
  taxInput: "1102",
  inventory: "1201",
  fixedAsset: "1301",
  accumulatedDepreciation: "1401",
  payable: "2001",
  taxPayable: "2101",
  openingBalanceSuspense: "3999",
  revenue: "4001",
  purchases: "5001",
  depreciationExpense: "6001",
};

export const DEFAULT_ACCOUNTS = [
  { code: DEFAULT_ACCOUNT_CODES.otherIncome, name: "Pendapatan Lain-lain", type: "revenue", normalBalance: "credit", isSystem: true },
  { code: DEFAULT_ACCOUNT_CODES.transport, name: "Beban Transportasi", type: "expense", normalBalance: "debit", isSystem: true },
  { code: DEFAULT_ACCOUNT_CODES.internet, name: "Beban Internet", type: "expense", normalBalance: "debit", isSystem: true },
  { code: DEFAULT_ACCOUNT_CODES.cash, name: "Kas", type: "asset", normalBalance: "debit", isSystem: true },
  { code: DEFAULT_ACCOUNT_CODES.receivable, name: "Piutang Usaha", type: "asset", normalBalance: "debit", isSystem: true },
  { code: DEFAULT_ACCOUNT_CODES.taxInput, name: "Pajak Masukan", type: "asset", normalBalance: "debit", isSystem: true },
  { code: DEFAULT_ACCOUNT_CODES.inventory, name: "Persediaan", type: "asset", normalBalance: "debit", isSystem: true },
  { code: DEFAULT_ACCOUNT_CODES.fixedAsset, name: "Aset Tetap", type: "asset", normalBalance: "debit", isSystem: true },
  { code: DEFAULT_ACCOUNT_CODES.accumulatedDepreciation, name: "Akumulasi Penyusutan", type: "asset", normalBalance: "credit", isSystem: true },
  { code: DEFAULT_ACCOUNT_CODES.payable, name: "Hutang Usaha", type: "liability", normalBalance: "credit", isSystem: true },
  { code: DEFAULT_ACCOUNT_CODES.taxPayable, name: "Hutang Pajak", type: "liability", normalBalance: "credit", isSystem: true },
  { code: DEFAULT_ACCOUNT_CODES.capital, name: "Modal", type: "equity", normalBalance: "credit", isSystem: true },
  { code: DEFAULT_ACCOUNT_CODES.revenue, name: "Penjualan", type: "revenue", normalBalance: "credit", isSystem: true },
  { code: DEFAULT_ACCOUNT_CODES.purchases, name: "Pembelian", type: "expense", normalBalance: "debit", isSystem: true },
  { code: "6008", name: "Beban Selisih Persediaan", type: "expense", normalBalance: "debit", isSystem: true },
  { code: DEFAULT_ACCOUNT_CODES.cogs, name: "HPP", type: "expense", normalBalance: "debit", isSystem: true },
  { code: DEFAULT_ACCOUNT_CODES.depreciationExpense, name: "Beban Penyusutan", type: "expense", normalBalance: "debit", isSystem: true },
  { code: DEFAULT_ACCOUNT_CODES.bank, name: "Rekening Bank", type: "asset", normalBalance: "debit", isSystem: true },
  { code: DEFAULT_ACCOUNT_CODES.outputVat, name: "PPN Keluaran", type: "liability", normalBalance: "credit", isSystem: true },
  { code: DEFAULT_ACCOUNT_CODES.salary, name: "Beban Gaji", type: "expense", normalBalance: "debit", isSystem: true },
  { code: DEFAULT_ACCOUNT_CODES.rent, name: "Beban Sewa", type: "expense", normalBalance: "debit", isSystem: true },
  { code: DEFAULT_ACCOUNT_CODES.utilities, name: "Beban Listrik dan Air", type: "expense", normalBalance: "debit", isSystem: true },
  { code: DEFAULT_ACCOUNT_CODES.administration, name: "Beban Administrasi", type: "expense", normalBalance: "debit", isSystem: true },
  { code: DEFAULT_ACCOUNT_CODES.openingBalanceSuspense, name: "Saldo Awal Sementara", type: "equity", normalBalance: "debit", isSystem: true },
];

export function isCashAccount(account: { type: string; code: string; name: string }) {
  return account.type === "asset" && (
    account.code === DEFAULT_ACCOUNT_CODES.cash ||
    account.code === DEFAULT_ACCOUNT_CODES.bank ||
    /^(kas|bank|rekening bank|giro)\b/i.test(account.name.trim())
  );
}
