import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { DEFAULT_ACCOUNT_CODES, isCashAccount } from "../accounts/accounts.defaults";

type AccountSummary = {
  id: string;
  code: string;
  name: string;
  type: string;
  normalBalance: string;
  debit: number;
  credit: number;
  net: number;
};

type BalanceCategories = {
  cash: number;
  receivable: number;
  inventory: number;
  prepaid: number;
  prepaidTax: number;
  otherCurrentAssets: number;
  fixedAssetsGross: number;
  accumulatedDepreciation: number;
  fixedAssetsNet: number;
  payables: number;
  bankDebtShort: number;
  otherCurrentLiabilities: number;
  bankDebtLong: number;
  financingDebt: number;
  equityCapital: number;
  retainedEarnings: number;
  totalCurrentAssets: number;
  totalNonCurrentAssets: number;
  totalAssets: number;
  totalCurrentLiabilities: number;
  totalLongTermLiabilities: number;
  totalLiabilities: number;
  totalEquity: number;
};

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async getRangeStatement(userId: string, companyId: string, fromStr: string, toStr: string) {
    await this.assertMember(userId, companyId);
    const from = this.parseDate(fromStr);
    const to = this.parseDate(toStr);
    if (from > to) throw new BadRequestException("Rentang tanggal tidak valid");
    const start = new Date(from);
    start.setUTCHours(0, 0, 0, 0);
    const end = new Date(to);
    end.setUTCHours(24, 0, 0, 0);
    return this.buildReport(companyId, start, end);
  }

  async getNotesSummary(userId: string, companyId: string, fromStr: string, toStr: string) {
    await this.assertMember(userId, companyId);
    const from = this.parseDate(fromStr);
    const to = this.parseDate(toStr);
    if (from > to) throw new BadRequestException("Rentang tanggal tidak valid");
    const start = new Date(from);
    start.setUTCHours(0, 0, 0, 0);
    const end = new Date(to);
    end.setUTCHours(24, 0, 0, 0);

    const report = await this.buildReport(companyId, start, end);

    return {
      ...report,
      totals: {
        ...report.totals,
        inventoryValue: report.totals.inventoryValue,
      },
    };
  }

  async getDailyStatement(userId: string, companyId: string, date?: string) {
    await this.assertMember(userId, companyId);
    const target = this.parseDate(date);
    const start = new Date(target);
    start.setUTCHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setUTCDate(start.getUTCDate() + 1);
    return this.buildReport(companyId, start, end);
  }

  async getBalanceSnapshot(userId: string, companyId: string, asOf?: string) {
    await this.assertMember(userId, companyId);
    const target = this.parseDate(asOf);
    const end = new Date(target);
    end.setUTCHours(23, 59, 59, 999);
    return this.buildBalanceSnapshot(companyId, end);
  }

  async getDashboardLedger(userId: string, companyId: string, asOf: string) {
    await this.assertMember(userId, companyId);
    const end = this.parseDate(asOf);
    end.setUTCHours(23, 59, 59, 999);
    const months = Array.from({ length: 12 }, (_, i) => ({
      month: new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 11 + i, 1)).toISOString().slice(0, 7),
      masuk: 0, keluar: 0, bersih: 0, balance: 0, pemasukan: 0, biaya: 0, profit: 0,
    }));
    const lines = await this.prisma.journalLine.findMany({
      where: { entry: { companyId, status: "posted", date: { lte: end } }, account: { companyId, type: { in: ["asset", "expense", "revenue"] } } },
      select: {
        debit: true, credit: true, entryId: true,
        entry: { select: { date: true } },
        account: { select: { id: true, code: true, name: true, type: true } },
      },
    });
    const accounts = new Map<string, { code: string; name: string; balance: number }>();
    const expenses = new Map<string, { date: string; total: number; category: string }>();
    const movements = new Map<string, { month: string; amount: number }>();
    for (const { account, debit, credit, entry, entryId } of lines) {
      const amount = Number(debit) - Number(credit);
      if (account.type !== "asset") {
        const month = months.find(m => m.month === entry.date.toISOString().slice(0, 7));
        if (!month) continue;
        if (account.type === "revenue") month.pemasukan -= amount;
        else {
          month.biaya += amount;
          if (account.code !== DEFAULT_ACCOUNT_CODES.cogs && month === months[11]) {
            const expense = expenses.get(account.id) ?? { date: month.month + "-01", total: 0, category: account.name };
            expense.total += amount;
            expenses.set(account.id, expense);
          }
        }
        continue;
      }
      const row = accounts.get(account.id) ?? { code: account.code, name: account.name, balance: 0 };
      row.balance += amount;
      accounts.set(account.id, row);
      if (!isCashAccount(account)) continue;
      // Net transfers between cash accounts within the same journal entry.
      const movement = movements.get(entryId) ?? { month: entry.date.toISOString().slice(0, 7), amount: 0 };
      movement.amount += amount;
      movements.set(entryId, movement);
    }
    let balance = 0;
    for (const movement of movements.values()) {
      const bucket = months.find(item => item.month === movement.month);
      if (!bucket) balance += movement.amount;
      else if (movement.amount > 0) bucket.masuk += movement.amount;
      else bucket.keluar -= movement.amount;
    }
    for (const month of months) {
      month.profit = month.pemasukan - month.biaya;
      month.bersih = month.masuk - month.keluar;
      balance += month.bersih;
      month.balance = balance;
    }
    return { months, expenses: [...expenses.values()], accounts: [...accounts.values()].sort((a, b) => a.code.localeCompare(b.code)) };
  }

  async getFinancialRatios(
    userId: string,
    companyId: string,
    fromStr: string,
    toStr: string,
    asOf?: string,
  ) {
    await this.assertMember(userId, companyId);

    const from = this.parseDate(fromStr);
    const to = this.parseDate(toStr);
    if (from > to) throw new BadRequestException("Rentang tanggal tidak valid");
    const start = new Date(from);
    start.setUTCHours(0, 0, 0, 0);
    const rangeEnd = new Date(to);
    rangeEnd.setUTCHours(24, 0, 0, 0);

    const snapshotTarget = this.parseDate(asOf ?? toStr);
    const snapshotEnd = new Date(snapshotTarget);
    snapshotEnd.setUTCHours(23, 59, 59, 999);

    const [report, balance] = await Promise.all([
      this.buildReport(companyId, start, rangeEnd),
      this.buildBalanceSnapshot(companyId, snapshotEnd),
    ]);

    const costOfSales = this.sumExpenses(report.accounts, (account) =>
      account.code === "5002" || this.hasKeywords(account.name, ["hpp", "harga pokok", "cost of goods sold"]),
    );
    const interestExpense = this.sumExpenses(report.accounts, (account) =>
      this.hasKeywords(account.name, ["beban bunga", "biaya bunga", "bunga pinjaman", "bunga bank", "bunga leasing", "interest"]),
    );
    const taxExpense = this.sumExpenses(report.accounts, (account) =>
      this.hasKeywords(account.name, ["beban pajak", "biaya pajak", "pajak penghasilan", "income tax"]),
    );
    const depreciationAndAmortization = this.sumExpenses(report.accounts, (account) =>
      account.code === "6001" || this.hasKeywords(account.name, ["beban penyusutan", "penyusutan", "depresiasi", "amortisasi"]),
    );

    const otherIncome = report.accounts.filter(a => a.type === "revenue" &&
      (a.code === DEFAULT_ACCOUNT_CODES.otherIncome || /lain|bunga/i.test(a.name))).reduce((sum, a) => sum + a.net, 0);
    const netSales = report.totals.revenue - otherIncome;
    const netProfit = report.totals.netProfit;
    const grossProfit = netSales - costOfSales;
    const ebit = netProfit + taxExpense + interestExpense;
    const operatingProfit = ebit;
    const ebitda = ebit + depreciationAndAmortization;

    const categories = balance.categories;
    const currentAssets = categories.totalCurrentAssets;
    const currentLiabilities = categories.totalCurrentLiabilities;
    const totalAssets = categories.totalAssets;
    const totalLiabilities = categories.totalLiabilities;
    const totalEquity = categories.totalEquity;
    const interestBearingDebt = categories.bankDebtShort + categories.bankDebtLong + categories.financingDebt;

    return {
      from: report.from,
      to: report.to,
      asOf: balance.asOf,
      inputs: {
        currentAssets,
        currentLiabilities,
        cash: categories.cash,
        totalAssets,
        totalLiabilities,
        totalEquity,
        interestBearingDebt,
        netSales,
        costOfSales,
        grossProfit,
        operatingProfit,
        ebit,
        ebitda,
        netProfit,
        interestExpense,
        taxExpense,
        depreciationAndAmortization,
      },
      liquidity: {
        currentRatioPct: this.percentage(currentAssets, currentLiabilities),
        cashRatioPct: this.percentage(categories.cash, currentLiabilities),
      },
      debtManagement: {
        netWorkingCapital: currentAssets - currentLiabilities,
        debtToEquity: this.divide(totalLiabilities, totalEquity),
        debtToAssets: this.divide(totalLiabilities, totalAssets),
        equityToAssets: this.divide(totalEquity, totalAssets),
        netInterestBearingDebtToEquity: this.divide(interestBearingDebt - categories.cash, totalEquity),
        interestCoverageRatio: this.divide(ebit, interestExpense),
        interestBearingDebtToEbitda: this.divide(interestBearingDebt, ebitda),
      },
      profitability: {
        grossProfitMarginPct: this.percentage(grossProfit, netSales),
        operatingProfitMarginPct: this.percentage(operatingProfit, netSales),
        ebitdaMarginPct: this.percentage(ebitda, netSales),
        netProfitMarginPct: this.percentage(netProfit, netSales),
        roaPct: this.percentage(netProfit, totalAssets),
        roePct: this.percentage(netProfit, totalEquity),
      },
    };
  }

  private async buildReport(companyId: string, start: Date, end: Date) {
    const lines = await this.prisma.journalLine.findMany({
      where: {
        entry: {
          companyId,
          status: "posted",
          date: { gte: start, lt: end },
        },
      },
      include: {
        entry: { select: { source: true } },
        account: { select: { id: true, code: true, name: true, type: true, normalBalance: true } },
      },
    });

    const accountMap = new Map<string, AccountSummary>();
    const totalsByType: Record<string, number> = {
      asset: 0,
      liability: 0,
      equity: 0,
      revenue: 0,
      expense: 0,
    };

    const openingLines: AccountSummary[] = [];
    let inventoryAdjustments = 0;
    let inventoryPurchases = 0;
    const purchaseSources = new Set(["purchase", "payable", "purchase_return", "purchase_cancellation", "payable_return", "payable_cancellation"]);
    const cashByEntry = new Map<string, number>();
    let capitalCash = 0;
    let cashIn = 0;
    let cashOut = 0;
    let receivableChange = 0;
    let payableChange = 0;

    for (const line of lines) {
      const debit = Number(line.debit ?? 0);
      const credit = Number(line.credit ?? 0);
      const account = line.account;
      if (account.code === DEFAULT_ACCOUNT_CODES.inventory && ["stock_gain", "stock_loss"].includes(line.entry?.source ?? "")) {
        inventoryAdjustments += debit - credit;
      }
      if (line.entry?.source === "opening_balance_item_le" || line.entry?.source === "opening_product") {
        openingLines.push({ ...account, debit, credit, net: debit - credit });
      }
      if (account.code === DEFAULT_ACCOUNT_CODES.inventory && purchaseSources.has(line.entry?.source ?? "")) {
        inventoryPurchases += debit - credit;
      }

      const existing = accountMap.get(account.id) ?? {
        id: account.id,
        code: account.code,
        name: account.name,
        type: account.type,
        normalBalance: account.normalBalance,
        debit: 0,
        credit: 0,
        net: 0,
      };

      existing.debit += debit;
      existing.credit += credit;
      existing.net =
        (account.type === "revenue" || (account.type !== "expense" && account.normalBalance === "credit"))
          ? existing.credit - existing.debit
          : existing.debit - existing.credit;

      accountMap.set(account.id, existing);

      if (totalsByType[account.type] !== undefined) {
        totalsByType[account.type] +=
          ["equity", "liability", "revenue"].includes(account.type) ? credit - debit : debit - credit;
      }

      if (isCashAccount(account)) {
        if (line.entryId) cashByEntry.set(line.entryId, (cashByEntry.get(line.entryId) ?? 0) + debit - credit);
        else { cashIn += debit; cashOut += credit; }
      }
      if (account.code === DEFAULT_ACCOUNT_CODES.receivable) {
        receivableChange += debit - credit;
      }
      if (account.code === DEFAULT_ACCOUNT_CODES.payable) {
        payableChange += credit - debit;
      }
    }

    for (const net of cashByEntry.values()) {
      cashIn += Math.max(net, 0);
      cashOut += Math.max(-net, 0);
    }
    for (const line of lines) {
      if (line.account.code === DEFAULT_ACCOUNT_CODES.capital && cashByEntry.get(line.entryId) &&
          line.entry?.source !== "opening_balance_item_le") {
        capitalCash += Number(line.credit) - Number(line.debit);
      }
    }
    const revenue = totalsByType.revenue ?? 0;
    const expense = totalsByType.expense ?? 0;
    const netProfit = revenue - expense;
    const balanceCategories = this.buildBalanceCategories(Array.from(accountMap.values()), netProfit);

    return {
      from: start.toISOString().slice(0, 10),
      to: new Date(end.getTime() - 1).toISOString().slice(0, 10),
      totals: {
        revenue,
        expense,
        netProfit,
        cashIn,
        cashOut,
        netCash: cashIn - cashOut,
        receivableChange,
        payableChange,
        inventoryValue: balanceCategories.inventory,
        inventoryPurchases, inventoryAdjustments,
        capitalCash,
      },
      openingMovements: this.buildBalanceCategories(openingLines, 0),
      byType: totalsByType,
      accounts: Array.from(accountMap.values()).sort((a, b) => a.code.localeCompare(b.code)),
    };
  }

  private async buildBalanceSnapshot(companyId: string, end: Date) {
    const lines = await this.prisma.journalLine.findMany({
      where: {
        entry: {
          companyId,
          status: "posted",
          date: { lte: end },
        },
      },
      include: {
        account: { select: { id: true, code: true, name: true, type: true, normalBalance: true } },
      },
    });

    const accountMap = new Map<string, AccountSummary>();
    const totalsByType: Record<string, number> = {
      asset: 0,
      liability: 0,
      equity: 0,
      revenue: 0,
      expense: 0,
    };

    for (const line of lines) {
      const debit = Number(line.debit ?? 0);
      const credit = Number(line.credit ?? 0);
      const account = line.account;

      const existing = accountMap.get(account.id) ?? {
        id: account.id,
        code: account.code,
        name: account.name,
        type: account.type,
        normalBalance: account.normalBalance,
        debit: 0,
        credit: 0,
        net: 0,
      };

      existing.debit += debit;
      existing.credit += credit;
      existing.net =
        (account.type === "revenue" || (account.type !== "expense" && account.normalBalance === "credit"))
          ? existing.credit - existing.debit
          : existing.debit - existing.credit;

      accountMap.set(account.id, existing);

      if (totalsByType[account.type] !== undefined) {
        totalsByType[account.type] +=
          ["equity", "liability", "revenue"].includes(account.type) ? credit - debit : debit - credit;
      }
    }

    const accounts = Array.from(accountMap.values()).sort((a, b) => a.code.localeCompare(b.code));
    const currentEarnings = (totalsByType.revenue ?? 0) - (totalsByType.expense ?? 0);
    const categories = this.buildBalanceCategories(accounts, currentEarnings);
    const openingBalanceAccount = accounts.find((account) => account.code === DEFAULT_ACCOUNT_CODES.openingBalanceSuspense);
    const openingBalanceSuspense = openingBalanceAccount ? openingBalanceAccount.debit - openingBalanceAccount.credit : 0;

    return {
      asOf: end.toISOString().slice(0, 10),
      openingBalanceSuspense,
      byType: totalsByType,
      accounts,
      categories,
    };
  }

  private buildBalanceCategories(accounts: AccountSummary[], currentEarnings: number): BalanceCategories {
    let cash = 0, receivable = 0, inventory = 0, prepaid = 0, prepaidTax = 0, otherCurrentAssets = 0;
    let fixedAssetsGross = 0, accumulatedDepreciation = 0;
    let payables = 0, bankDebtShort = 0, otherCurrentLiabilities = 0, bankDebtLong = 0, financingDebt = 0;
    let equityCapital = 0, retainedEarnings = currentEarnings;
    for (const account of accounts) {
      const { code, type, debit, credit } = account;
      const name = account.name.toLowerCase();
      const value = debit - credit;
      if (type === "asset") {
        if (isCashAccount(account)) cash += value;
        else if (code === DEFAULT_ACCOUNT_CODES.receivable || /piutang/.test(name)) receivable += value;
        else if (code.startsWith("14") || /akumulasi penyusutan/.test(name)) accumulatedDepreciation -= value;
        else if (code.startsWith("12") || /persediaan/.test(name)) inventory += value;
        else if (code.startsWith("13") || /aset tetap|peralatan/.test(name)) fixedAssetsGross += value;
        else if (/pajak dibayar di *muka/.test(name)) prepaidTax += value;
        else if (code.startsWith("15") || /dibayar di *muka|prepaid/.test(name)) prepaid += value;
        else otherCurrentAssets += value;
      } else if (type === "liability") {
        const bank = /utang bank|pinjaman bank/.test(name);
        const longTerm = /jangka panjang/.test(name) || (/^2[3-9]/.test(code) && !/jangka pendek/.test(name));
        if (code === DEFAULT_ACCOUNT_CODES.payable || /utang usaha/.test(name)) payables -= value;
        else if (longTerm && bank) bankDebtLong -= value;
        else if (longTerm) financingDebt -= value;
        else if (bank) bankDebtShort -= value;
        else otherCurrentLiabilities -= value;
      } else if (type === "equity" && code !== DEFAULT_ACCOUNT_CODES.openingBalanceSuspense) {
        if (code.startsWith("30") || /modal|saham/.test(name)) equityCapital -= value;
        else retainedEarnings -= value;
      }
    }

    const fixedAssetsNet = fixedAssetsGross - accumulatedDepreciation;
    const totalCurrentAssets = cash + receivable + inventory + prepaid + prepaidTax + otherCurrentAssets;
    const totalNonCurrentAssets = fixedAssetsNet;
    const totalAssets = totalCurrentAssets + totalNonCurrentAssets;

    const totalCurrentLiabilities = payables + bankDebtShort + otherCurrentLiabilities;
    const totalLongTermLiabilities = bankDebtLong + financingDebt;
    const totalLiabilities = totalCurrentLiabilities + totalLongTermLiabilities;
    const totalEquity = equityCapital + retainedEarnings;

    return {
      cash,
      receivable,
      inventory,
      prepaid,
      prepaidTax,
      otherCurrentAssets,
      fixedAssetsGross,
      accumulatedDepreciation,
      fixedAssetsNet,
      payables,
      bankDebtShort,
      otherCurrentLiabilities,
      bankDebtLong,
      financingDebt,
      equityCapital,
      retainedEarnings,
      totalCurrentAssets,
      totalNonCurrentAssets,
      totalAssets,
      totalCurrentLiabilities,
      totalLongTermLiabilities,
      totalLiabilities,
      totalEquity,
    };
  }

  private sumExpenses(accounts: AccountSummary[], predicate: (account: AccountSummary) => boolean) {
    return accounts
      .filter((account) => account.type === "expense" && predicate(account))
      .reduce((total, account) => total + account.net, 0);
  }

  private hasKeywords(value: string, keywords: string[]) {
    const normalized = value.toLowerCase();
    return keywords.some((keyword) => normalized.includes(keyword));
  }

  private divide(numerator: number, denominator: number): number | null {
    return denominator <= 0 || !Number.isFinite(denominator) ? null : numerator / denominator;
  }

  private percentage(numerator: number, denominator: number): number | null {
    const ratio = this.divide(numerator, denominator);
    return ratio === null ? null : ratio * 100;
  }

  private parseDate(date?: string) {
    if (!date) return new Date();
    const parsed = new Date(date);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException("Invalid date");
    }
    return parsed;
  }

  private async assertMember(userId: string, companyId: string) {
    const membership = await this.prisma.companyMember.findUnique({
      where: { userId_companyId: { userId, companyId } },
    });
    if (!membership) {
      throw new ForbiddenException("Not a member of this company");
    }
    return membership;
  }
}
