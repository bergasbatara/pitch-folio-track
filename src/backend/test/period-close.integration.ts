import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../src/prisma/prisma.service";
import { FixedAssetsService } from "../src/fixed-assets/fixed-assets.service";
import { CompaniesService } from "../src/companies/companies.service";
import { ReportsService } from "../src/reports/reports.service";
import { TaxesService } from "../src/taxes/taxes.service";

async function verify() {
  if (!process.env.TRADE_TEST_DATABASE_URL) throw new Error("Use a disposable migrated database");
  process.env.DATABASE_URL = process.env.TRADE_TEST_DATABASE_URL;
  const db = new PrismaService();
  try {
    const assets = new FixedAssetsService(db);
    const companies = new CompaniesService(db);
    const reports = new ReportsService(db);
    const taxes = new TaxesService(db);
    const { id: user } = await db.user.create({ data: { email: randomUUID() + "@example.invalid", name: "Test", password: "unused" } });
    const { id } = await db.company.create({ data: { name: "Test", members: { create: { userId: user } } } });
    const data = { name: "Motor", assetType: "tetap", category: "kendaraan", acquisitionCost: 1000001, residualValue: 100000,
      usefulLifeMonths: 3, depreciationMethod: "straight_line", acquisitionDate: new Date("2025-01-20") };
    const motor = await assets.createAsset(user, id, data);
    const land = await assets.createAsset(user, id, { ...data, name: "Tanah", category: "tanah" });
    const preview = await assets.monthly(user, id, "2025-01", false);
    assert.equal(preview.items.length, 1);
    assert.equal(preview.total, 300000);
    await assert.rejects(assets.monthly(user, id, "2025-01", true, undefined, "stale"), /berubah/);
    const concurrent = await Promise.all([1,2].map(() => assets.monthly(user, id, "2025-01", true, undefined, preview.version)));
    assert.equal(concurrent.reduce((sum,r) => sum + r.total, 0), 300000);
    await assert.rejects(assets.deleteAsset(user, id, motor.id), /penyusutan/);
    await assert.rejects(assets.updateAsset(user, id, motor.id, { acquisitionCost: 123 }), /penyusutan/);
    await assets.monthly(user, id, "2025-02", true);
    await assets.monthly(user, id, "2025-03", true);
    assert.equal((await assets.monthly(user, id, "2025-04", false)).total, 0);
    const snapshot = await reports.getBalanceSnapshot(user, id, "2025-03-31");
    assert.equal(snapshot.categories.accumulatedDepreciation, 900001);
    assert.equal(snapshot.categories.fixedAssetsNet, 1100001);
    assert.equal(snapshot.categories.totalAssets, snapshot.categories.totalEquity + snapshot.categories.totalLiabilities);
    assert.equal(snapshot.accounts.find(a => a.code === "6001")?.debit, 900001);
    const close = { closedThrough: "2025-03-31" };
    await companies.updateCompany(user, id, close);
    const entry = await db.journalEntry.findFirstOrThrow({ where: { companyId: id, source: "depreciation" }, include: { lines: true } });
    await assert.rejects(db.journalEntry.update({ where: { id: entry.id }, data: { date: new Date("2025-04-01") } }));
    await assert.rejects(db.journalEntry.delete({ where: { id: entry.id } }));
    await assert.rejects(db.journalLine.update({ where: { id: entry.lines[0].id }, data: { debit: 1 } }));
    await assert.rejects(db.journalEntry.create({ data: { companyId: id, date: new Date("2025-03-31T23:59:59Z") } }));
    await assert.rejects(assets.deleteAsset(user, id, land.id), /ditutup/);
    await assert.rejects(assets.createAsset(user, id, data), /ditutup/);
    await assert.rejects(assets.monthly(user, id, "2025-03", true), /ditutup/);
    await assert.rejects(taxes.postTaxSettlement(user, id, { amount: 2000, date: new Date("2025-03-31") }), /ditutup/);
    await taxes.postTaxSettlement(user, id, { amount: 2000, date: new Date("2025-04-01") });
    await companies.updateCompany(user, id, { closedThrough: null });
    await taxes.postTaxSettlement(user, id, { amount: 2000, date: new Date("2025-03-31") });
    assert.equal(await db.auditLog.count({ where: { companyId: id, userId: user, action: { in: ["period_close","period_reopen"] } } }), 2);
    console.log("Period controls, concurrent depreciation, residual value, journal and tax locks passed");
  } finally { await db.onModuleDestroy(); }
}
void verify().catch(error => { console.error(error); process.exitCode = 1; });
