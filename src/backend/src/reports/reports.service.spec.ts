import { BadRequestException } from "@nestjs/common";
import { ReportsService } from "./reports.service";

describe("ReportsService", () => {
  const makeService = () => {
    const prisma = {
      companyMember: { findUnique: jest.fn() },
      journalLine: { findMany: jest.fn() },
      product: { findMany: jest.fn() },
    };
    const service = new ReportsService(prisma as any);
    return { service, prisma };
  };

  it("clears suspense only when the matching opening asset is posted", async () => {
    const { service, prisma } = makeService();
    prisma.companyMember.findUnique.mockResolvedValue({ role: "owner" });
    const suspense = { id: "s", code: "3999", type: "equity", name: "Saldo Awal Sementara", normalBalance: "debit" };
    const value = 10_000_000;
    prisma.journalLine.findMany.mockResolvedValue([
      { debit: value, credit: 0, account: suspense },
      { debit: 0, credit: value, account: { ...suspense, id: "e", code: "3001", name: "Modal", normalBalance: "credit" } },
      { debit: 0, credit: value, account: suspense },
      { debit: value, credit: 0, account: { ...suspense, id: "a", code: "1002", type: "asset", name: "BCA" } },
      { debit: 50, credit: 0, account: { ...suspense, id: "i", code: "1205", type: "asset", name: "Persediaan Peralatan" } },
      { debit: 0, credit: 50, account: { ...suspense, id: "l", code: "2900", type: "liability", name: "Utang Lainnya", normalBalance: "credit" } },
    ]);
    expect(await service.getBalanceSnapshot("u", "c", "2026-12-16")).toMatchObject({
      openingBalanceSuspense: 0,
      categories: { totalAssets: value + 50, cash: value, totalLiabilities: 50, totalEquity: value, fixedAssetsGross: 0 },
    });
  });

  it("carries cash forward, nets transfers and keeps credit sales out of cash", async () => {
    const { service, prisma } = makeService();
    prisma.companyMember.findUnique.mockResolvedValue({ role: "owner" });
    const line = (entryId: string, code: string, amount: number, date = "2026-12-01") => ({
      entryId, account: { id: code, code, type: "asset", name: code },
      entry: { date: new Date(date) }, debit: Math.max(amount, 0), credit: Math.max(-amount, 0),
    });
    prisma.journalLine.findMany.mockResolvedValue([
      line("opening", "1001", 100, "2024-01-01"), line("transfer", "1001", -30),
      line("transfer", "1002", 30), line("credit", "1101", 150), line("payment", "1001", -120),
    ]);
    const result = await service.getDashboardLedger("u", "c", "2026-12-16");
    expect(result.months[11]).toMatchObject({ masuk: 0, keluar: 120, balance: -20 });
    expect(prisma.journalLine.findMany.mock.calls[0][0].where.entry).toMatchObject({ companyId: "c", status: "posted" });
  });

  it("builds a daily statement summary from posted journal lines", async () => {
    const { service, prisma } = makeService();
    prisma.companyMember.findUnique.mockResolvedValue({ role: "owner" });
    prisma.journalLine.findMany.mockResolvedValue([
      { debit: 1000, credit: 0, account: { id: "cash", code: "1001", name: "Kas", type: "asset", normalBalance: "debit" } },
      { debit: 500, credit: 0, account: { id: "inventory", code: "1201", name: "Persediaan", type: "asset", normalBalance: "debit" } },
      { debit: 0, credit: 1000, account: { id: "rev", code: "4001", name: "Penjualan", type: "revenue", normalBalance: "credit" } },
      { debit: 0, credit: 500, account: { id: "ap", code: "2001", name: "Hutang Usaha", type: "liability", normalBalance: "credit" } },
    ]);

    const report = await service.getDailyStatement("user-1", "company-1", "2026-01-12");

    expect(report.totals.revenue).toBe(1000);
    expect(report.totals.cashIn).toBe(1000);
    expect(report.totals.inventoryValue).toBe(500);
    expect(report.accounts).toHaveLength(4);
  });

  it("builds a balance snapshot from posted journal truth and excludes opening balance suspense from retained earnings", async () => {
    const { service, prisma } = makeService();
    prisma.companyMember.findUnique.mockResolvedValue({ role: "owner" });
    prisma.journalLine.findMany.mockResolvedValue([
      { debit: 3000, credit: 0, account: { id: "cash", code: "1001", name: "Kas", type: "asset", normalBalance: "debit" } },
      { debit: 2000, credit: 0, account: { id: "inventory", code: "1201", name: "Persediaan", type: "asset", normalBalance: "debit" } },
      { debit: 1500, credit: 0, account: { id: "cash", code: "1001", name: "Kas", type: "asset", normalBalance: "debit" } },
      { debit: 0, credit: 500, account: { id: "cash", code: "1001", name: "Kas", type: "asset", normalBalance: "debit" } },
      { debit: 0, credit: 3000, account: { id: "capital", code: "3001", name: "Modal", type: "equity", normalBalance: "credit" } },
      { debit: 400, credit: 0, account: { id: "suspense", code: "3999", name: "Saldo Awal Sementara", type: "equity", normalBalance: "debit" } },
      { debit: 0, credit: 400, account: { id: "suspense", code: "3999", name: "Saldo Awal Sementara", type: "equity", normalBalance: "credit" } },
      { debit: 0, credit: 1500, account: { id: "revenue", code: "4001", name: "Penjualan", type: "revenue", normalBalance: "credit" } },
      { debit: 500, credit: 0, account: { id: "expense", code: "5001", name: "Pembelian", type: "expense", normalBalance: "debit" } },
      { debit: 0, credit: 2000, account: { id: "payable", code: "2001", name: "Hutang Usaha", type: "liability", normalBalance: "credit" } },
    ]);

    const snapshot = await service.getBalanceSnapshot("user-1", "company-1", "2026-01-12");

    expect(snapshot.categories.inventory).toBe(2000);
    expect(snapshot.categories.equityCapital).toBe(3000);
    expect(snapshot.categories.retainedEarnings).toBe(1000);
    expect(snapshot.categories.totalAssets).toBe(6000);
    expect(snapshot.categories.totalLiabilities + snapshot.categories.totalEquity).toBe(6000);
  });

  it("exposes the opening-balance suspense behind the demo discrepancy without including it in equity", async () => {
    const { service, prisma } = makeService();
    prisma.companyMember.findUnique.mockResolvedValue({ role: "owner" });
    prisma.journalLine.findMany.mockResolvedValue([
      { debit: 500_000, credit: 0, account: { id: "cash", code: "1001", name: "Kas", type: "asset", normalBalance: "debit" } },
      { debit: 0, credit: 500_000, account: { id: "sales", code: "4001", name: "Penjualan", type: "revenue", normalBalance: "credit" } },
      { debit: 1_000_000, credit: 0, account: { id: "expense", code: "5001", name: "Pembelian", type: "expense", normalBalance: "debit" } },
      { debit: 0, credit: 1_000_000, account: { id: "payable", code: "2001", name: "Hutang Usaha", type: "liability", normalBalance: "credit" } },
      { debit: 10_000_000, credit: 0, account: { id: "suspense", code: "3999", name: "Saldo Awal Sementara", type: "equity", normalBalance: "debit" } },
      { debit: 0, credit: 10_000_000, account: { id: "capital", code: "3001", name: "Setoran Pemilik", type: "equity", normalBalance: "credit" } },
    ]);

    const result = await service.getBalanceSnapshot("user-1", "company-1", "2026-11-27");

    expect(result).toMatchObject({
      openingBalanceSuspense: 10_000_000,
      categories: { totalAssets: 500_000, totalLiabilities: 1_000_000, totalEquity: 9_500_000 },
    });
  });

  it("reports asset cost, posted depreciation, and net book value as of the cutoff", async () => {
    const { service, prisma } = makeService();
    prisma.companyMember.findUnique.mockResolvedValue({ role: "owner" });
    prisma.journalLine.findMany.mockResolvedValue([
      { debit: 20_000_000, credit: 0, account: { id: "asset", code: "1301", name: "Aset Tetap", type: "asset", normalBalance: "debit" } },
      { debit: 0, credit: 1_000_000, account: { id: "dep", code: "1401", name: "Akumulasi Penyusutan", type: "asset", normalBalance: "credit" } },
      { debit: 200_000, credit: 0, account: { id: "advance", code: "1502", name: "Pajak Dibayar Dimuka", type: "asset", normalBalance: "debit" } },
    ]);

    const result = await service.getBalanceSnapshot("user-1", "company-1", "2026-11-27");

    expect(result.categories).toMatchObject({
      fixedAssetsGross: 20_000_000,
      accumulatedDepreciation: 1_000_000,
      fixedAssetsNet: 19_000_000,
      prepaid: 0,
      prepaidTax: 200_000,
      totalCurrentAssets: 200_000,
    });
  });

  it("counts bank settlements and tax-bearing journals correctly in the range statement", async () => {
    const { service, prisma } = makeService();
    prisma.companyMember.findUnique.mockResolvedValue({ role: "owner" });
    prisma.journalLine.findMany.mockResolvedValue([
      { debit: 1110, credit: 0, account: { id: "recv", code: "1101", name: "Piutang Usaha", type: "asset", normalBalance: "debit" } },
      { debit: 0, credit: 1000, account: { id: "revenue", code: "4001", name: "Penjualan", type: "revenue", normalBalance: "credit" } },
      { debit: 0, credit: 110, account: { id: "taxPayable", code: "2101", name: "PPN Keluaran", type: "liability", normalBalance: "credit" } },
      { debit: 1110, credit: 0, account: { id: "bank", code: "1002", name: "Bank BCA", type: "asset", normalBalance: "debit" } },
      { debit: 0, credit: 1110, account: { id: "recv", code: "1101", name: "Piutang Usaha", type: "asset", normalBalance: "debit" } },
      { debit: 400, credit: 0, account: { id: "purchase", code: "5001", name: "Pembelian", type: "expense", normalBalance: "debit" } },
      { debit: 44, credit: 0, account: { id: "taxInput", code: "1102", name: "PPN Masukan", type: "asset", normalBalance: "debit" } },
      { debit: 0, credit: 444, account: { id: "payable", code: "2001", name: "Hutang Usaha", type: "liability", normalBalance: "credit" } },
      { debit: 444, credit: 0, account: { id: "payable", code: "2001", name: "Hutang Usaha", type: "liability", normalBalance: "credit" } },
      { debit: 0, credit: 444, account: { id: "bank", code: "1002", name: "Bank BCA", type: "asset", normalBalance: "debit" } },
    ]);

    const report = await service.getRangeStatement("user-1", "company-1", "2026-02-01", "2026-02-28");

    expect(report.totals.revenue).toBe(1000);
    expect(report.totals.expense).toBe(400);
    expect(report.totals.cashIn).toBe(1110);
    expect(report.totals.cashOut).toBe(444);
    expect(report.totals.receivableChange).toBe(0);
    expect(report.totals.payableChange).toBe(0);
  });

  it("counts bank balances, capital, retained earnings, and current earnings in the balance snapshot", async () => {
    const { service, prisma } = makeService();
    prisma.companyMember.findUnique.mockResolvedValue({ role: "owner" });
    prisma.journalLine.findMany.mockResolvedValue([
      { debit: 5000, credit: 0, account: { id: "bank", code: "1002", name: "Bank Operasional", type: "asset", normalBalance: "debit" } },
      { debit: 0, credit: 5000, account: { id: "capital", code: "3001", name: "Modal Disetor", type: "equity", normalBalance: "credit" } },
      { debit: 2000, credit: 0, account: { id: "inventory", code: "1201", name: "Persediaan", type: "asset", normalBalance: "debit" } },
      { debit: 0, credit: 2000, account: { id: "retained", code: "3101", name: "Saldo Laba", type: "equity", normalBalance: "credit" } },
      { debit: 1500, credit: 0, account: { id: "bank", code: "1002", name: "Bank Operasional", type: "asset", normalBalance: "debit" } },
      { debit: 0, credit: 1500, account: { id: "revenue", code: "4001", name: "Penjualan", type: "revenue", normalBalance: "credit" } },
      { debit: 500, credit: 0, account: { id: "expense", code: "5001", name: "Pembelian", type: "expense", normalBalance: "debit" } },
      { debit: 0, credit: 500, account: { id: "bank", code: "1002", name: "Bank Operasional", type: "asset", normalBalance: "debit" } },
      { debit: 1000, credit: 0, account: { id: "bank", code: "1002", name: "Bank Operasional", type: "asset", normalBalance: "debit" } },
      { debit: 0, credit: 1000, account: { id: "payable", code: "2001", name: "Hutang Usaha", type: "liability", normalBalance: "credit" } },
      { debit: 400, credit: 0, account: { id: "suspense", code: "3999", name: "Saldo Awal Sementara", type: "equity", normalBalance: "debit" } },
      { debit: 0, credit: 400, account: { id: "suspense", code: "3999", name: "Saldo Awal Sementara", type: "equity", normalBalance: "credit" } },
    ]);

    const snapshot = await service.getBalanceSnapshot("user-1", "company-1", "2026-02-28");

    expect(snapshot.categories.cash).toBe(7000);
    expect(snapshot.categories.inventory).toBe(2000);
    expect(snapshot.categories.equityCapital).toBe(5000);
    expect(snapshot.categories.retainedEarnings).toBe(3000);
    expect(snapshot.categories.totalAssets).toBe(9000);
    expect(snapshot.categories.totalLiabilities + snapshot.categories.totalEquity).toBe(9000);
  });

  it("calculates financial ratios from posted profit and balance-sheet journal lines", async () => {
    const { service, prisma } = makeService();
    prisma.companyMember.findUnique.mockResolvedValue({ role: "owner" });

    const rangeLines = [
      { debit: 0, credit: 1000, account: { id: "sales", code: "4001", name: "Penjualan", type: "revenue", normalBalance: "credit" } },
      { debit: 400, credit: 0, account: { id: "cogs", code: "5002", name: "HPP", type: "expense", normalBalance: "debit" } },
      { debit: 200, credit: 0, account: { id: "operating", code: "6100", name: "Beban Operasional", type: "expense", normalBalance: "debit" } },
      { debit: 50, credit: 0, account: { id: "interest", code: "6200", name: "Beban Bunga Bank", type: "expense", normalBalance: "debit" } },
      { debit: 50, credit: 0, account: { id: "tax", code: "6300", name: "Beban Pajak Penghasilan", type: "expense", normalBalance: "debit" } },
      { debit: 100, credit: 0, account: { id: "depreciation", code: "6001", name: "Beban Penyusutan", type: "expense", normalBalance: "debit" } },
    ];
    const balanceLines = [
      ...rangeLines,
      { debit: 500, credit: 0, account: { id: "cash", code: "1001", name: "Kas", type: "asset", normalBalance: "debit" } },
      { debit: 300, credit: 0, account: { id: "receivable", code: "1101", name: "Piutang Usaha", type: "asset", normalBalance: "debit" } },
      { debit: 200, credit: 0, account: { id: "inventory", code: "1201", name: "Persediaan", type: "asset", normalBalance: "debit" } },
      { debit: 1000, credit: 0, account: { id: "fixed", code: "1301", name: "Aset Tetap", type: "asset", normalBalance: "debit" } },
      { debit: 0, credit: 100, account: { id: "accDep", code: "1401", name: "Akumulasi Penyusutan", type: "asset", normalBalance: "credit" } },
      { debit: 0, credit: 200, account: { id: "payable", code: "2001", name: "Hutang Usaha", type: "liability", normalBalance: "credit" } },
      { debit: 0, credit: 300, account: { id: "bankShort", code: "2201", name: "Utang Bank Jangka Pendek", type: "liability", normalBalance: "credit" } },
      { debit: 0, credit: 400, account: { id: "bankLong", code: "2301", name: "Utang Bank Jangka Panjang", type: "liability", normalBalance: "credit" } },
      { debit: 0, credit: 100, account: { id: "leasing", code: "2401", name: "Utang Leasing", type: "liability", normalBalance: "credit" } },
      { debit: 0, credit: 700, account: { id: "capital", code: "3001", name: "Modal", type: "equity", normalBalance: "credit" } },
    ];
    prisma.journalLine.findMany.mockResolvedValueOnce(rangeLines).mockResolvedValueOnce(balanceLines);

    const ratios = await service.getFinancialRatios("user-1", "company-1", "2026-01-01", "2026-12-31");
    expect(ratios.liquidity.currentRatioPct).toBeCloseTo(200);
    expect(ratios.liquidity.cashRatioPct).toBeCloseTo(100);
    expect(ratios.debtManagement.netWorkingCapital).toBe(500);
    expect(ratios.debtManagement.debtToEquity).toBeCloseTo(1000 / 900);
    expect(ratios.debtManagement.interestCoverageRatio).toBeCloseTo(6);
    expect(ratios.debtManagement.interestBearingDebtToEbitda).toBeCloseTo(2);
    expect(ratios.profitability.grossProfitMarginPct).toBeCloseTo(60);
    expect(ratios.profitability.ebitdaMarginPct).toBeCloseTo(40);
    expect(ratios.profitability.roaPct).toBeCloseTo((200 / 1900) * 100);
  });

  it("includes the complete last day of an annual range", async () => {
    const { service, prisma } = makeService();
    prisma.companyMember.findUnique.mockResolvedValue({ role: "owner" });
    prisma.journalLine.findMany.mockResolvedValue([]);

    const report = await service.getRangeStatement("user-1", "company-1", "2024-01-01", "2024-12-31");

    expect(prisma.journalLine.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { entry: { companyId: "company-1", status: "posted", date: {
        gte: new Date("2024-01-01T00:00:00.000Z"),
        lt: new Date("2025-01-01T00:00:00.000Z"),
      } } },
    }));
    expect(report).toMatchObject({ from: "2024-01-01", to: "2024-12-31" });
  });

  it("rejects invalid report dates", async () => {
    const { service, prisma } = makeService();
    prisma.companyMember.findUnique.mockResolvedValue({ role: "owner" });

    await expect(service.getRangeStatement("user-1", "company-1", "nope", "2026-01-12")).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("separates opening cash and signs contra-revenue by statement type", async () => {
    const {service, prisma} = makeService();
    prisma.companyMember.findUnique.mockResolvedValue({role: "owner"});
    const account = {id:"c",code:"1001",name:"Kas",type:"asset",normalBalance:"debit"};
    const entry = {source:"opening_balance_item_le"};
    prisma.journalLine.findMany.mockResolvedValue([
      {entryId:"opening",entry,account,debit:700,credit:0},
      {entryId:"opening",entry,account:{...account,id:"m",code:"3001",type:"equity",name:"Modal"},debit:0,credit:700},
      {entryId:"return",account:{...account,id:"r",code:"4099",type:"revenue",name:"Retur"},debit:50,credit:0},
      {entryId:"return",account,debit:0,credit:50},
    ]);
    const result = await service.getRangeStatement("u","c","2026-01-01","2026-01-31");
    expect(result.openingMovements.cash).toBe(700);
    expect(result.totals).toMatchObject({netCash:650,capitalCash:0,revenue:-50});
    expect(result.accounts.find(a=>a.id==="r")?.net).toBe(-50);
  });

  it("returns unavailable ratios for negative equity or zero sales and rejects reversed ranges", async () => {
    const {service, prisma} = makeService();
    prisma.companyMember.findUnique.mockResolvedValue({role:"owner"});
    prisma.journalLine.findMany.mockResolvedValue([{debit:100,credit:0,
      account:{id:"m",code:"3001",name:"Modal",type:"equity",normalBalance:"credit"}}]);
    const ratios = await service.getFinancialRatios("u","c","2026-01-01","2026-01-31");
    expect(ratios.profitability.roePct).toBeNull();
    expect(ratios.profitability.netProfitMarginPct).toBeNull();
    await expect(service.getRangeStatement("u","c","2026-02-01","2026-01-01")).rejects.toThrow(BadRequestException);
  });
});
