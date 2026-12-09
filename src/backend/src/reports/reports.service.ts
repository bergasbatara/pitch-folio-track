import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { DEFAULT_ACCOUNT_CODES } from "../accounts/accounts.defaults";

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

  private isCashLikeAccount(account: Pick<AccountSummary, "code" | "name" | "type">) {
    const name = account.name.toLowerCase();
    return account.type === "asset" && (
      account.code === DEFAULT_ACCOUNT_CODES.cash ||
      name.includes("kas") ||
      name.includes("bank")
    );
  }

  async getRangeStatement(userId: string, companyId: string, fromStr: string, toStr: string) {
    await this.assertMember(userId, companyId);
    const from = this.parseDate(fromStr);
    const to = this.parseDate(toStr);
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

    const netSales = report.totals.revenue;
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

    let cashIn = 0;
    let cashOut = 0;
    let receivableChange = 0;
    let payableChange = 0;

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
        account.normalBalance === "credit"
          ? existing.credit - existing.debit
          : existing.debit - existing.credit;

      accountMap.set(account.id, existing);

      if (totalsByType[account.type] !== undefined) {
        totalsByType[account.type] +=
          account.normalBalance === "credit" ? credit - debit : debit - credit;
      }

      if (this.isCashLikeAccount(account)) {
        cashIn += debit;
        cashOut += credit;
      }
      if (account.code === DEFAULT_ACCOUNT_CODES.receivable) {
        receivableChange += debit - credit;
      }
      if (account.code === DEFAULT_ACCOUNT_CODES.payable) {
        payableChange += credit - debit;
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
      },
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
        account.normalBalance === "credit"
          ? existing.credit - existing.debit
          : existing.debit - existing.credit;

      accountMap.set(account.id, existing);

      if (totalsByType[account.type] !== undefined) {
        totalsByType[account.type] +=
          account.normalBalance === "credit" ? credit - debit : debit - credit;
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
    const lower = (value: string) => value.toLowerCase();
    const hasName = (acc: AccountSummary, keywords: string[]) =>
      keywords.some((kw) => lower(acc.name).includes(kw));
    const hasPrefix = (acc: AccountSummary, prefixes: string[]) =>
      prefixes.some((prefix) => acc.code.startsWith(prefix));
    const sum = (items: AccountSummary[]) => items.reduce((total, acc) => total + (acc.net ?? 0), 0);

    const cash = sum(accounts.filter((acc) => this.isCashLikeAccount(acc)));
    const receivable = sum(accounts.filter((acc) =>
      acc.code === DEFAULT_ACCOUNT_CODES.receivable || hasName(acc, ["piutang"])
    ));
    const inventory = sum(accounts.filter((acc) =>
      acc.code === DEFAULT_ACCOUNT_CODES.inventory || hasPrefix(acc, ["12"]) || hasName(acc, ["persediaan"])
    ));
    const fixedAssetsGross = sum(accounts.filter((acc) =>
      acc.code === DEFAULT_ACCOUNT_CODES.fixedAsset || hasPrefix(acc, ["13"]) || hasName(acc, ["aset tetap", "peralatan"])
    ));
    const accumulatedDepreciation = sum(accounts.filter((acc) =>
      acc.code === DEFAULT_ACCOUNT_CODES.accumulatedDepreciation || hasPrefix(acc, ["14"]) || hasName(acc, ["akumulasi penyusutan"])
    ));
    const isPrepaidTax = (acc: AccountSummary) => acc.type === "asset" && hasName(acc, ["pajak dibayar dimuka"]);
    const prepaid = sum(accounts.filter((acc) =>
      acc.type === "asset" && !isPrepaidTax(acc) &&
      (hasPrefix(acc, ["15"]) || hasName(acc, ["dibayar dimuka", "prepaid"]))
    ));
    const prepaidTax = sum(accounts.filter(isPrepaidTax));

    const assetAccounts = accounts.filter((acc) => acc.type === "asset");
    const excludedAssetIds = new Set(
      accounts
        .filter((acc) =>
          this.isCashLikeAccount(acc) ||
          acc.code === DEFAULT_ACCOUNT_CODES.receivable ||
          acc.code === DEFAULT_ACCOUNT_CODES.inventory ||
          acc.code === DEFAULT_ACCOUNT_CODES.fixedAsset ||
          acc.code === DEFAULT_ACCOUNT_CODES.accumulatedDepreciation ||
          hasPrefix(acc, ["12", "13", "14", "15"]) ||
          hasName(acc, ["kas", "bank", "piutang", "persediaan", "aset tetap", "peralatan", "akumulasi penyusutan", "dibayar dimuka", "prepaid"])
        )
        .map((acc) => acc.id),
    );

    const otherCurrentAssets = sum(assetAccounts.filter((acc) => !excludedAssetIds.has(acc.id) && !hasPrefix(acc, ["13", "14"])));

    const payableAccounts = accounts.filter(
      (acc) =>
        acc.type === "liability" &&
        (acc.code === DEFAULT_ACCOUNT_CODES.payable || hasName(acc, ["utang usaha", "hutang usaha"])),
    );
    const payables = sum(payableAccounts);
    const payableIds = new Set(payableAccounts.map((acc) => acc.id));
    const bankDebtShortAccounts = accounts.filter((acc) =>
      hasName(acc, ["utang bank", "pinjaman bank"]) && (hasPrefix(acc, ["21", "22"]) || hasName(acc, ["jangka pendek"]))
    );
    const bankDebtShort = sum(bankDebtShortAccounts);
    const currentLiabilityIds = new Set(bankDebtShortAccounts.map((acc) => acc.id));
    const otherCurrentLiabilities = sum(accounts.filter((acc) =>
      acc.type === "liability" &&
      (hasPrefix(acc, ["20", "21", "22"]) || hasName(acc, ["jangka pendek"])) &&
      !payableIds.has(acc.id) &&
      !currentLiabilityIds.has(acc.id)
    ));
    const bankDebtLong = sum(accounts.filter((acc) =>
      hasName(acc, ["utang bank", "pinjaman bank"]) && (hasPrefix(acc, ["23", "24"]) || hasName(acc, ["jangka panjang"]))
    ));
    const financingDebt = sum(accounts.filter((acc) =>
      hasName(acc, ["pembiayaan", "leasing"]) &&
      (hasPrefix(acc, ["23", "24"]) || hasName(acc, ["jangka panjang"]))
    ));

    const isEquityCapital = (acc: AccountSummary) =>
      acc.type === "equity" && (hasName(acc, ["modal", "saham"]) || hasPrefix(acc, ["30"]));
    const equityCapital = sum(accounts.filter(isEquityCapital));
    const retainedEarnings =
      sum(accounts.filter((acc) =>
        acc.type === "equity" &&
        acc.code !== DEFAULT_ACCOUNT_CODES.openingBalanceSuspense &&
        !isEquityCapital(acc)
      )) + currentEarnings;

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
    return denominator === 0 ? null : numerator / denominator;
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
