import { ReportsService } from "../src/reports/reports.service";
import { ProductsService } from "../src/products/products.service";
import { ReceivablesService } from "../src/receivables/receivables.service";
import { PayablesService } from "../src/receivables/payables.service";
// Run with ts-node against a disposable, migrated database only.
import assert from "node:assert/strict";
import { PrismaService } from "../src/prisma/prisma.service";
import { SalesService } from "../src/sales/sales.service";
import { PurchasesService } from "../src/purchases/purchases.service";

async function verify() {
  if (!process.env.TRADE_TEST_DATABASE_URL) throw new Error("Set TRADE_TEST_DATABASE_URL to a disposable database");
  process.env.DATABASE_URL = process.env.TRADE_TEST_DATABASE_URL;
  const db = new PrismaService();
  try {
    const sales = new SalesService(db);
    const purchases = new PurchasesService(db);
    const user = await db.user.create({ data: { name: "Tester", password: "unused", email: crypto.randomUUID() + "@example.invalid" } });
    const { id: companyId } = await db.company.create({ data: { name: "Test", members: { create: { userId: user.id } } } });
    const other = await db.company.create({ data: { name: "Other" } });
    const customer = await db.customer.create({ data: { companyId, name: "Ayu", type: "individu" } });
    const foreign = await db.customer.create({ data: { companyId: other.id, name: "Other", type: "individu" } });
    const supplier = await db.supplier.create({ data: { companyId, name: "PT ABC", type: "perusahaan" } });
    const { id: productId } = await db.product.create({ data: { companyId, name: "Kopi", stock: 0, price: 150000 } });
    const date = new Date("2026-12-05T12:00:00Z");
    const dueDate = "2027-01-04";
    const purchase = await purchases.createPurchase(user.id, companyId, {
      supplierId: supplier.id, productId, quantity: 4, unitCost: 80000, itemName: "ignored", date, dueDate,
    });
    assert.equal(purchase.documentNumber, "PB-202612-0001");
    assert.equal(purchase.itemName, "Kopi");
    const payable = await db.payable.findFirstOrThrow({ where: { purchaseId: purchase.id } });
    assert.equal(payable.supplierName, supplier.name);
    assert.equal(payable.dueDate.toISOString().slice(0,10), dueDate);
    const input = { productId, quantity: 1, pricePerUnit: 150000, soldAt: date, dueDate };
    await assert.rejects(sales.createSale(user.id, companyId, input), /Pilih pelanggan/);
    await assert.rejects(sales.createSale(user.id, companyId, { ...input, customerId: foreign.id }), /Kontak/);
    await assert.rejects(sales.createSale(user.id, companyId, { ...input, customerId: customer.id, dueDate: "2026-12-01" }), /jatuh tempo/);
    const sale = await sales.createSale(user.id, companyId, { ...input, customerId: customer.id });
    assert.equal(sale.documentNumber, "INV-202612-0001");
    const bill = await db.receivable.findFirstOrThrow({ where: { saleId: sale.id } });
    assert.equal(bill.customerName, customer.name);
    assert.equal(bill.amount, 150000);
    assert.equal(bill.dueDate.toISOString().slice(0,10), dueDate);
    const journals = await db.journalEntry.findMany({ where: { companyId }, include: { lines: true } });
    assert.equal(journals.length, 3);
    assert.equal(sale.costOfGoods, 80000);
    const reports = new ReportsService(db);
    const ar = new ReceivablesService(db);
    const ap = new PayablesService(db);
    const report = await reports.getRangeStatement(user.id, companyId, "2026-12-01", "2026-12-05");
    assert.equal(report.totals.inventoryPurchases, 320000);
    assert.equal(report.totals.netProfit, 70000);
    assert.equal(report.totals.inventoryValue, 240000);
    for (const entry of journals) {
      assert.equal(entry.date.toISOString(), date.toISOString());
      assert.match(entry.memo ?? "", /(?:INV|PB)-202612-0001/);
      assert.equal(entry.lines.reduce((sum, line) => sum + line.debit - line.credit, 0), 0);
    }
    const dashboard = await reports.getDashboardLedger(user.id, companyId, "2026-12-05");
    assert.equal(dashboard.months[11].profit, 70000);
    assert.equal(dashboard.expenses.length, 0);
    const firstPayment = { paidAmount: 50000, paymentAccountCode: "1002", expectedPaidAmount: 0, paymentDate: date };
    const partial = await ar.updateReceivable(user.id, companyId, bill.id, firstPayment);
    assert.equal(partial.status, "partial");
    await assert.rejects(ar.updateReceivable(user.id, companyId, bill.id, firstPayment));
    await assert.rejects(ar.updateReceivable(user.id, companyId, bill.id, { paidAmount: 150001 }));
    const paid = await ar.updateReceivable(user.id, companyId, bill.id, { paidAmount: 150000, expectedPaidAmount: 50000, paymentDate: date });
    assert.equal(paid.status, "paid");
    await ap.updatePayable(user.id, companyId, payable.id, { paidAmount: 100000, paymentAccountCode: "1002", paymentDate: date });
    await assert.rejects(ap.deletePayable(user.id, companyId, payable.id));
    const snapshot = await reports.getBalanceSnapshot(user.id, companyId, "2026-12-05");
    assert.equal(snapshot.categories.cash, 50000);
    assert.equal(snapshot.categories.receivable, 0);
    assert.equal(snapshot.categories.payables, 220000);
    assert.equal(snapshot.categories.totalAssets, snapshot.categories.totalLiabilities + snapshot.categories.totalEquity);
    assert.equal(snapshot.accounts.find(a => a.code === "1002")?.net, -50000);
    assert.equal(await db.journalEntry.count({ where: { companyId, source: "receivable_payment" } }), 2);
    const cash = await sales.createSale(user.id, companyId, { ...input, settlementType: "cash" });
    assert.equal(cash.documentNumber, "INV-202612-0002");
    assert.equal(cash.dueDate, null);
    assert.equal(await db.receivable.count({ where: { companyId } }), 1);
    const reversal = await sales.createSaleReturn(user.id, companyId, cash.id);
    assert.equal(reversal.documentNumber, "INV-K-202612-0001");
    assert.equal((await db.product.findUniqueOrThrow({ where: { id: productId } })).stock, 3);
    assert.equal(Number((await db.product.findUniqueOrThrow({ where: { id: productId } })).inventoryValue), 240000);
    const now = new Date();
    const concurrent = await Promise.allSettled([1, 2].map(() =>
      sales.createSale(user.id, companyId, { ...input, soldAt: now, quantity: 2, settlementType: "cash" })
    ));
    assert.equal(concurrent.filter(result => result.status === "fulfilled").length, 1);
    assert.equal((await db.product.findUniqueOrThrow({ where: { id: productId } })).stock, 1);
    const service = await db.product.create({ data: { companyId, type: "jasa", name: "Konsultasi", price: 150000, stock: 0 } });
    const serviceSale = await sales.createSale(user.id, companyId, { ...input, productId: service.id, settlementType: "cash" });
    assert.match(serviceSale.documentNumber ?? "", /^INV-202612-/);
    await sales.createSaleCancellation(user.id, companyId, serviceSale.id);
    assert.equal((await db.product.findUniqueOrThrow({ where: { id: service.id } })).stock, 0);
    await purchases.createPurchase(user.id, companyId, { productId, itemName: "Kopi", quantity: 1, unitCost: 120000, date: now, settlementType: "cash" });
    const weighted = await sales.createSale(user.id, companyId, { ...input, soldAt: now, settlementType: "cash" });
    assert.equal(weighted.costOfGoods, 100000);
    const products = new ProductsService(db);
    const legacy = await db.product.create({ data: { companyId, name: "Legacy", stock: 2, price: 90000 } });
    await assert.rejects(sales.createSale(user.id, companyId, { ...input, productId: legacy.id, settlementType: "cash" }), /Verifikasi/);
    await products.updateProduct(user.id, companyId, legacy.id, { verifiedValue: 100000 });
    await assert.rejects(products.updateProduct(user.id, companyId, legacy.id, { verifiedValue: 90000 }));
    const opening = await products.createProduct(user.id, companyId, { name: "Teh", stock: 2, price: 50000, buyPrice: 30000 });
    assert.equal(Number(opening.inventoryValue), 60000);
    assert.equal(await db.journalEntry.count({ where: { companyId, source: "opening_product" } }), 1);
    const tax = await db.taxCode.create({ data: { companyId, name: "PPN", code: "PPN", rate: 11 } });
    const taxed = await sales.createSale(user.id, companyId, { productId: opening.id, customerId: customer.id, quantity: 1,
      pricePerUnit: 50000, taxCodeId: tax.id, soldAt: now });
    const taxedBill = await db.receivable.findFirstOrThrow({ where: { saleId: taxed.id } });
    const originalJournal = () => db.journalEntry.findFirstOrThrow({
      where: { companyId, source: "receivable", sourceId: taxedBill.id }, include: { lines: { orderBy: { id: "asc" } } },
    });
    const before = await originalJournal();
    assert.equal(before.lines.length, 3);
    await ar.updateReceivable(user.id, companyId, taxedBill.id, { paidAmount: 10000 });
    assert.deepEqual(await originalJournal(), before);
    const returned = await purchases.createPurchase(user.id, companyId, {
      supplierId: supplier.id, productId: opening.id, itemName: "Teh", quantity: 1, unitCost: 40000, date: now,
    });
    await purchases.createPurchaseReturn(user.id, companyId, returned.id);
    const voidBill = await db.payable.findFirstOrThrow({ where: { purchaseId: returned.id } });
    assert.equal(voidBill.status, "voided");
    await assert.rejects(ap.updatePayable(user.id, companyId, voidBill.id, { paidAmount: 1000 }));
    assert.equal(Number((await db.product.findUniqueOrThrow({ where: { id: opening.id } })).inventoryValue), 30000);
    await db.customer.delete({ where: { id: customer.id } });
    const archived = await db.sale.findUniqueOrThrow({ where: { id: sale.id } });
    assert.equal(archived.customerId, null);
    assert.equal(archived.customerName, "Ayu");
    console.log("Trade document integration passed");
  } finally {
    await db.onModuleDestroy();
  }
}
void verify().catch(error => { console.error(error); process.exitCode = 1; });
