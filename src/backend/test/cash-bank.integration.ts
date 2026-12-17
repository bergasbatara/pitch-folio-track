// Set TRADE_TEST_DATABASE_URL to an isolated, migrated PostgreSQL database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../src/prisma/prisma.service";
import { AccountsService } from "../src/accounts/accounts.service";
import { JournalsService } from "../src/journals/journals.service";
import { ReportsService } from "../src/reports/reports.service";
import type { CashMovementDto } from "../src/journals/dto/cash-movement.dto";

async function verify() {
  if (!process.env.TRADE_TEST_DATABASE_URL) throw new Error("Disposable database required");
  process.env.DATABASE_URL = process.env.TRADE_TEST_DATABASE_URL;
  const db = new PrismaService();
  try {
    const user = await db.user.create({ data: { name: "Test", email: randomUUID() + "@example.invalid", password: "unused" } });
    const createCompany = () => db.company.create({ data: { name: "Cash test", members: { create: { userId: user.id } } } });
    const { id } = await createCompany();
    const accounts = new AccountsService(db);
    const chart = await accounts.listAccounts(user.id, id);
    const account = (code: string) => chart.find(a => a.code === code)!.id;
    const foreign = await accounts.listAccounts(user.id, (await createCompany()).id);
    const journals = new JournalsService(db);
    const reports = new ReportsService(db);
    const date = new Date().toISOString().slice(0, 10);
    const input = (kind: CashMovementDto["kind"], from: string, other: string, amount: number): CashMovementDto => ({
      kind, date, cashAccountId: account(from), otherAccountId: account(other), amount, requestId: randomUUID(), memo: "Test " + kind,
    });
    const post = (dto: CashMovementDto) => journals.postCash(user.id, id, dto);
    const deposit = input("cash_in", "1002", "3001", 1000000);
    const [first, retry] = await Promise.all([post(deposit), post(deposit)]);
    assert.equal(first.id, retry.id);
    assert.match(first.memo!, /^KM-\d{6}-0001/);
    await assert.rejects(post({ ...deposit, amount: 1 }), /permintaan/);
    await assert.rejects(post(input("cash_transfer", "1001", "1001", 50)));
    await assert.rejects(post(input("cash_out", "1001", "5002", 50)));
    await assert.rejects(post(input("cash_in", "1001", "4001", 50)));
    await assert.rejects(post({ ...input("cash_transfer", "1002", "1001", 50), otherAccountId: foreign[0].id }));
    await assert.rejects(journals.postCash(randomUUID(), id, deposit));
    await post(input("cash_in", "1001", "4002", 150000));
    const transfer = await post(input("cash_transfer", "1002", "1001", 300000));
    const expense = await post(input("cash_out", "1001", "6004", 80000));
    const range = await reports.getRangeStatement(user.id, id, date, date);
    assert.equal(range.totals.cashIn, 1150000);
    assert.equal(range.totals.cashOut, 80000);
    assert.equal(range.totals.capitalCash, 1000000);
    assert.equal(range.totals.netProfit, 70000);
    const dashboard = await reports.getDashboardLedger(user.id, id, date);
    assert.equal(dashboard.months[11].balance, 1070000);
    assert.equal(dashboard.months[11].masuk, 1150000);
    assert.equal(dashboard.months[11].keluar, 80000);
    assert.equal(dashboard.expenses[0].total, 80000);
    assert.equal(dashboard.accounts.find(a => a.code === "1001")?.balance, 370000);
    assert.equal(dashboard.accounts.find(a => a.code === "1002")?.balance, 700000);
    const balance = await reports.getBalanceSnapshot(user.id, id, date);
    assert.equal(balance.categories.totalEquity, balance.categories.cash);
    await journals.reverseEntry(user.id, id, expense.id);
    const attempts = await Promise.allSettled([journals.reverseEntry(user.id, id, transfer.id), journals.reverseEntry(user.id, id, transfer.id)]);
    assert.equal(attempts.filter(a => a.status === "fulfilled").length, 1);
    await journals.reverseEntry(user.id, id, first.id);
    const final = await reports.getRangeStatement(user.id, id, date, date);
    assert.equal(final.totals.netCash, 150000);
    assert.equal(final.totals.capitalCash, 0);
    assert.equal(final.totals.netProfit, 150000);
    await db.company.update({ where: { id }, data: { closedThrough: new Date(date) } });
    await assert.rejects(post(input("cash_out", "1001", "6002", 50)), /ditutup/);
    console.log("Cash and bank integration passed");
  } finally {
    await db.onModuleDestroy();
  }
}
void verify().catch(error => { console.error(error); process.exitCode = 1; });
