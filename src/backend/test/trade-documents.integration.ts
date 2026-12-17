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
    assert.equal(journals.length, 2);
    for (const entry of journals) {
      assert.equal(entry.date.toISOString(), date.toISOString());
      assert.match(entry.memo ?? "", /(?:INV|PB)-202612-0001/);
      assert.equal(entry.lines.reduce((sum, line) => sum + line.debit - line.credit, 0), 0);
    }
    const cash = await sales.createSale(user.id, companyId, { ...input, settlementType: "cash" });
    assert.equal(cash.documentNumber, "INV-202612-0002");
    assert.equal(cash.dueDate, null);
    assert.equal(await db.receivable.count({ where: { companyId } }), 1);
    const reversal = await sales.createSaleReturn(user.id, companyId, cash.id);
    assert.equal(reversal.documentNumber, "INV-K-202612-0001");
    assert.equal((await db.product.findUniqueOrThrow({ where: { id: productId } })).stock, 3);
    const concurrent = await Promise.allSettled([1, 2].map(() =>
      sales.createSale(user.id, companyId, { ...input, quantity: 2, settlementType: "cash" })
    ));
    assert.equal(concurrent.filter(result => result.status === "fulfilled").length, 1);
    assert.equal((await db.product.findUniqueOrThrow({ where: { id: productId } })).stock, 1);
    const service = await db.product.create({ data: { companyId, type: "jasa", name: "Konsultasi", price: 150000, stock: 0 } });
    const serviceSale = await sales.createSale(user.id, companyId, { ...input, productId: service.id, settlementType: "cash" });
    assert.equal(serviceSale.documentNumber, "INV-202612-0004");
    await sales.createSaleCancellation(user.id, companyId, serviceSale.id);
    assert.equal((await db.product.findUniqueOrThrow({ where: { id: service.id } })).stock, 0);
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
