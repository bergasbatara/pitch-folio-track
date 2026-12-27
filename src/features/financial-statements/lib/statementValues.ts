export type StatementAccount = {
  id: string;
  code: string;
  name: string;
  type: string;
  net: number;
};

export type StatementReport = {
  openingMovements?: Categories;
  totals: { netCash?: number; capitalCash?: number; inventoryAdjustments?: number; inventoryPurchases?: number; revenue: number; expense: number; netProfit: number };
  accounts: StatementAccount[];
};

export type BalanceSnapshot = {
  asOf: string;
  openingBalanceSuspense?: number;
  categories: typeof EMPTY_BALANCE;
};

export const EMPTY_BALANCE = {
  cash: 0, receivable: 0, inventory: 0, prepaid: 0, prepaidTax: 0, otherCurrentAssets: 0,
  fixedAssetsGross: 0, accumulatedDepreciation: 0, fixedAssetsNet: 0,
  payables: 0, bankDebtShort: 0, otherCurrentLiabilities: 0, bankDebtLong: 0, financingDebt: 0,
  equityCapital: 0, retainedEarnings: 0, totalCurrentAssets: 0, totalNonCurrentAssets: 0,
  totalAssets: 0, totalCurrentLiabilities: 0, totalLongTermLiabilities: 0, totalLiabilities: 0, totalEquity: 0,
};

type Categories = BalanceSnapshot['categories'];

function sumNamedAccounts(accounts: StatementAccount[] | undefined, keywords: string[]) {
  return (accounts ?? []).reduce((total, account) => {
    const name = account.name.toLowerCase();
    return keywords.some((keyword) => name.includes(keyword)) ? total + account.net : total;
  }, 0);
}

export function getCashFlowValues(report: StatementReport | null, start: Categories, end: Categories) {
  const netIncome = report?.totals.netProfit ?? 0;
  const depreciation = (report?.accounts ?? []).reduce((sum, a) =>
    sum + (a.type === 'expense' && (a.code === '6001' || /penyusutan|depresiasi/i.test(a.name)) ? a.net : 0), 0);
  const openingCash = report?.openingMovements?.cash ?? 0;
  const beginningBalance = start.cash;
  // Opening entries establish balances and are not operating, investing or financing flows.
  if (report?.openingMovements) {
    start = { ...start };
    for (const key of Object.keys(EMPTY_BALANCE) as (keyof Categories)[]) {
      start[key] += report.openingMovements[key] ?? 0;
    }
  }
  const taxExpense = sumNamedAccounts(report?.accounts, ['beban pajak', 'pph']);
  const receivableEffect = start.receivable - end.receivable;
  const inventoryEffect = start.inventory - end.inventory;
  const prepaidEffect = start.prepaid - end.prepaid;
  const prepaidTaxEffect = start.prepaidTax - end.prepaidTax;
  const otherAssetEffect = start.otherCurrentAssets - end.otherCurrentAssets;
  const payableEffect = end.payables - start.payables;
  const liabilityEffect = end.otherCurrentLiabilities - start.otherCurrentLiabilities;
  const workingCapitalEffect = liabilityEffect + receivableEffect + inventoryEffect + prepaidEffect + prepaidTaxEffect + otherAssetEffect + payableEffect;
  const fixedAssetChange = end.fixedAssetsGross - start.fixedAssetsGross;
  const bankDebtChange = (end.bankDebtShort + end.bankDebtLong) - (start.bankDebtShort + start.bankDebtLong);
  const financingDebtChange = end.financingDebt - start.financingDebt;

  const netOperatingCashFlow = netIncome + depreciation + workingCapitalEffect;
  const netFinancing = bankDebtChange + financingDebtChange + (report?.totals.capitalCash ?? 0);
  const calculatedCash = beginningBalance + openingCash + netOperatingCashFlow - fixedAssetChange + netFinancing;
  return {
    openingCash, calculatedCash, cashDifference: end.cash - calculatedCash, liabilityEffect,
    netIncome, depreciation, taxExpense, receivableEffect, inventoryEffect, prepaidEffect,
    prepaidTaxEffect, otherAssetEffect, payableEffect, workingCapitalEffect,
    netOperatingCashFlow,
    purchaseAsset: Math.max(fixedAssetChange, 0),
    saleAsset: Math.max(-fixedAssetChange, 0),
    netInvesting: -fixedAssetChange,
    bankDebtPayment: Math.max(-bankDebtChange, 0),
    bankDebtProceeds: Math.max(bankDebtChange, 0),
    financingPayment: Math.max(-financingDebtChange, 0),
    financingProceeds: Math.max(financingDebtChange, 0),
    capitalCash: report?.totals.capitalCash ?? 0,
    netFinancing,
    beginningBalance,
    endingBalance: end.cash,
    cashChange: end.cash - beginningBalance,
  };
}

export function getEquityValues(report: Pick<StatementReport, 'totals'> | null, start: Categories, end: Categories) {
  const netIncome = report?.totals.netProfit ?? 0;
  const capitalMovement = end.equityCapital - start.equityCapital;
  const beginningEquity = start.totalEquity;
  const endingEquity = end.totalEquity;
  return {
    beginningEquity, endingEquity, netIncome,
    additionalCapital: Math.max(capitalMovement, 0),
    withdrawals: Math.max(-capitalMovement, 0),
    otherMovement: endingEquity - beginningEquity - capitalMovement - netIncome,
  };
}

export const isCogsAccount = (a: {code: string; name: string}) =>
  a.code === '5002' || /\bhpp\b|harga pokok|cost of goods sold/i.test(a.name);
export const isOtherRevenue = (a: {code: string; name: string}) =>
  a.code === '4002' || /lain|bunga/i.test(a.name);

export function getCogsValues(report: StatementReport | null, start: Categories, end: Categories) {
  const expenses = report?.accounts.filter((account) => account.type === 'expense');
  const purchasedValue = report?.totals.inventoryPurchases ?? sumNamedAccounts(expenses, ['pembelian']);
  const reportedCogs = (expenses ?? []).reduce((sum, account) =>
    sum + (isCogsAccount(account) ? account.net : 0), 0);
  const beginningInventory = start.inventory;
  const endingInventory = end.inventory;
  const openingInventory = report?.openingMovements?.inventory ?? 0;
  const adjustments = report?.totals.inventoryAdjustments ?? 0;
  const impliedCogs = adjustments + beginningInventory + openingInventory + purchasedValue - endingInventory;
  const cogs = reportedCogs;
  const otherRevenue = (report?.accounts ?? []).filter(a => a.type === 'revenue' && isOtherRevenue(a))
    .reduce((total,a) => total + a.net, 0);
  const totalRevenue = (report?.totals.revenue ?? 0) - otherRevenue;
  const grossProfit = totalRevenue - cogs;
  return {
    beginningInventory, endingInventory, purchasedValue, reportedCogs, openingInventory, adjustments, impliedCogs, inventoryDifference: impliedCogs - cogs,
    cogs, totalRevenue, grossProfit,
    grossProfitMargin: totalRevenue > 0 ? grossProfit / totalRevenue * 100 : 0,
  };
}

export function getBalanceCheck(categories: Categories) {
  const { totalAssets, totalLiabilities, totalEquity } = categories;
  const totalLiabilitiesAndEquity = totalLiabilities + totalEquity;
  return { totalLiabilitiesAndEquity, difference: totalAssets - totalLiabilitiesAndEquity };
}
