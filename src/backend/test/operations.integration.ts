import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/prisma/prisma.service';
import { ProductsService } from '../src/products/products.service';
import { OperationsController } from '../src/products/operations.controller';
import { SalesService } from '../src/sales/sales.service';
import { ReceivablesService } from '../src/receivables/receivables.service';
import { AccountsService } from '../src/accounts/accounts.service';
import { ReportsService } from '../src/reports/reports.service';

async function verify() {
  if (!process.env.TRADE_TEST_DATABASE_URL)
    throw Error('Use a disposable migrated database');
  process.env.DATABASE_URL = process.env.TRADE_TEST_DATABASE_URL;
  const db = new PrismaService();
  try {
    const { id: user } = await db.user.create({
      data: {
        name: 'Test',
        password: 'unused',
        email: randomUUID() + '@example.invalid',
      },
    });
    const { id } = await db.company.create({
      data: { name: 'Test', members: { create: { userId: user } } },
    });
    const req = { user: { sub: user } };
    const app = new OperationsController(db);
    const date = new Date(),
      day = date.toISOString().slice(0, 10);
    await new AccountsService(db).listAccounts(user, id);
    const product = await new ProductsService(db).createProduct(user, id, {
      name: 'Kopi',
      stock: 10,
      buyPrice: 100,
      price: 150,
    });
    const current = async () => (await app.stock(req, id))[0];
    const version = async () => (await current()).updatedAt.toISOString();
    const input = {
      action: 'transfer',
      quantity: 6,
      direction: 'out',
      reason: 'Cabang',
      version: await version(),
    };
    await assert.rejects(
      app.adjust({ user: { sub: 'foreign' } }, id, product.id, input),
    );
    await app.adjust(req, id, product.id, input);
    await assert.rejects(app.adjust(req, id, product.id, input), /berubah/);
    const { id: customerId } = await db.customer.create({
      data: { companyId: id, name: 'Ayu', type: 'individu' },
    });
    const sell = (quantity: number) =>
      new SalesService(db).createSale(user, id, {
        productId: product.id,
        quantity,
        pricePerUnit: 150,
        customerId,
        soldAt: date,
      });
    await assert.rejects(sell(5), /gudang utama/);
    const sale = await sell(2);
    assert.equal(sale.costOfGoods, 200);
    const count = {
      action: 'count',
      quantity: 1,
      reason: 'Rusak',
      version: await version(),
    };
    const race = await Promise.allSettled([
      app.adjust(req, id, product.id, count),
      app.adjust(req, id, product.id, count),
    ]);
    assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal((await current()).stock, 7);
    assert.equal(Number((await current()).inventoryValue), 700);
    assert.equal((await current()).stockEvents.length, 4);
    const report = await new ReportsService(db).getRangeStatement(
      user,
      id,
      day,
      day,
    );
    assert.equal(report.totals.inventoryAdjustments, -100);
    assert.equal(report.openingMovements.inventory, 1000);
    const {
      receivables: [bill],
    } = await app.documents(req, id);
    await new ReceivablesService(db).updateReceivable(user, id, bill.id, {
      paidAmount: 100,
      paymentDate: date,
      paymentAccountCode: '1002',
      expectedPaidAmount: 0,
    });
    const docs = await app.documents(req, id);
    assert.equal(docs.payments[0].amount, 100);
    const line = await db.journalLine.findFirstOrThrow({
      where: { entryId: docs.payments[0].id, debit: 100 },
    });
    const match = {
      date: day,
      lineId: line.id,
      accountId: line.accountId,
      reference: 'REF-01',
      description: 'Setoran',
      amount: 100,
    };
    await assert.rejects(app.match(req, id, { ...match, amount: -100 }));
    await app.match(req, id, match);
    await assert.rejects(app.match(req, id, match));
    assert.equal((await app.matches(req, id)).length, 1);
    await app.unlink(req, id, line.id);
    assert.equal((await app.matches(req, id)).length, 0);
    assert.equal((await app.documents(req, id)).receivables[0].paidAmount, 100);
    const second = await sell(1);
    const inputGroup = { ids: [sale.id, second.id] };
    const { billingNumber } = await app.bundle(req, id, inputGroup);
    assert.match(billingNumber, /^FAG-/);
    await assert.rejects(app.bundle(req, id, inputGroup));
    assert.equal(
      (await app.documents(req, id)).sales.filter(
        (s) => s.billingNumber === billingNumber,
      ).length,
      2,
    );
    await db.company.update({ where: { id }, data: { closedThrough: date } });
    await assert.rejects(
      app.adjust(req, id, product.id, {
        ...count,
        quantity: 2,
        version: await version(),
      }),
      /ditutup/,
    );
    console.log('Operations integration passed');
  } finally {
    await db.onModuleDestroy();
  }
}
void verify().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
