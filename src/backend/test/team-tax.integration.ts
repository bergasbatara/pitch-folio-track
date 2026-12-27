import bcrypt from 'bcrypt';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { TrimPipe } from '../src/common/pipes/trim.pipe';
import { SalesService } from '../src/sales/sales.service';
import { PurchasesService } from '../src/purchases/purchases.service';

async function test() {
  if (!process.env.TRADE_TEST_DATABASE_URL)
    throw Error('Use disposable database');
  process.env.CONSULTATION_EMAIL = '';
  process.env.DATABASE_URL = process.env.TRADE_TEST_DATABASE_URL;
  process.env.JWT_ACCESS_SECRET = randomUUID();
  process.env.JWT_REFRESH_SECRET = randomUUID();
  process.env.FRONTEND_URL = 'http://localhost:5100';
  process.env.JWT_ACCESS_KEYS = '';
  process.env.JWT_REFRESH_KEYS = '';
  const { AppModule } = require('../src/app.module');
  const app = await NestFactory.create(AppModule, {
    logger: false,
    abortOnError: false,
  });
  app.useGlobalPipes(
    new TrimPipe(),
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  await app.init();
  try {
    const db = app.get(PrismaService);
    const create = () =>
      db.user.create({
        data: {
          name: 'Test',
          email: randomUUID() + '@example.invalid',
          password: 'unused',
        },
      });
    const owner = await create(),
      invitee = await create(),
      other = await create();
    const company = await db.company.create({
      data: { name: 'Test', members: { create: { userId: owner.id } } },
    });
    const companyId = company.id;
    const second = await db.company.create({
      data: { name: 'Other', members: { create: { userId: invitee.id } } },
    });
    await db.plan.upsert({
      where: { id: 'business' },
      update: {},
      create: {
        id: 'business',
        name: 'Test',
        period: 'monthly',
        price: 1,
        currency: 'IDR',
        features: [],
      },
    });
    await db.subscription.create({
      data: {
        companyId,
        planId: 'business',
        status: 'active',
        startsAt: new Date(),
      },
    });
    const token = (u: typeof owner) =>
      'Bearer ' +
      new JwtService({ secret: process.env.JWT_ACCESS_SECRET }).sign({
        sub: u.id,
        email: u.email,
      });
    const http = request(app.getHttpServer());
    const base = '/companies/' + companyId;
    const post = (url: string, body: unknown, u = owner) =>
      http
        .post(url)
        .set('Authorization', token(u))
        .send(body as object);
    const get = (url: string, u = owner) =>
      http.get(url).set('Authorization', token(u));
    const { body: invite } = await post(base + '/invitations', {
      email: invitee.email,
      role: 'cashier',
    }).expect(201);
    const accept = (u: typeof owner) =>
      post('/companies/accept-invitation', { token: invite.token }, u);
    await accept(other).expect(400);
    await accept(invitee).expect(201);
    await accept(invitee).expect(400);
    assert.equal((await get('/companies/current', invitee)).body.id, companyId);
    await post('/companies/' + second.id + '/select', {}, invitee).expect(201);
    assert.equal((await get('/companies/current', invitee)).body.id, second.id);
    await get(base + '/members', invitee).expect(403);
    await get(base + '/sales', invitee).expect(200);
    await get(base + '/data', invitee).expect(403);
    await get(base + '/tax-register?month=2026-01', invitee).expect(403);
    await get(base + '/products', other).expect(403);
    const change = (role: string) =>
      http
        .patch(base + '/members/' + invitee.id)
        .set('Authorization', token(owner))
        .send({ role });
    await change('owner').expect(400);
    await change('warehouse').expect(200);
    await get(base + '/sales', invitee).expect(403);
    await get(base + '/operations/stock', invitee).expect(200);
    await change('accountant').expect(200);
    const upload = (dataset: string, rows: string[][], mode = 'import') =>
      post(base + '/data/' + mode, { dataset, rows });
    const contact = ['Ayu', 'individu', '', '', '', '1234567890123456'];
    await upload('customers', [contact], 'preview').expect(201);
    assert.equal(await db.customer.count({ where: { companyId } }), 0);
    await upload('customers', [contact, contact]).expect(400);
    assert.equal(await db.customer.count({ where: { companyId } }), 0);
    await upload('customers', [contact]).expect(201);
    await upload('customers', [contact]).expect(409);
    await upload('suppliers', [
      ['PT Test', 'perusahaan', '', '', '', ''],
    ]).expect(201);
    await upload('accounts', [['8100', 'Lainnya', 'expense', 'debit']]).expect(
      201,
    );
    const day = new Date().toISOString().slice(0, 10),
      month = day.slice(0, 7);
    await upload('opening', [
      ['1001', day, '100', ''],
      ['3001', day, '100', ''],
    ]).expect(201);
    await upload('products', [
      ['K', 'Kopi', 'barang', 'pcs', '1000', '2000', '5'],
    ]).expect(201);
    const item = await db.product.findFirstOrThrow({ where: { companyId } });
    assert.equal(Number(item.inventoryValue), 5000);
    assert.equal((await get(base + '/data')).body.history.length, 5);
    const ppn = await db.taxCode.create({
      data: { companyId, name: 'PPN', code: 'PPN', rate: 10 },
    });
    const customer = await db.customer.findFirstOrThrow({
      where: { companyId },
    });
    const purchase = await new PurchasesService(db).createPurchase(
      owner.id,
      companyId,
      {
        productId: item.id,
        itemName: item.name,
        quantity: 1,
        unitCost: 1000,
        settlementType: 'cash',
        taxCodeId: ppn.id,
        date: new Date(),
      },
    );
    const sales = new SalesService(db);
    const sale = await sales.createSale(owner.id, companyId, {
      productId: item.id,
      quantity: 1,
      pricePerUnit: 2000,
      taxCodeId: ppn.id,
      customerId: customer.id,
      soldAt: new Date(),
    });
    const evidence = {
      date: day,
      kind: 'PPh 23',
      counterparty: 'PT Test',
      reference: 'BP01',
      direction: 'incoming',
      base: 1000,
      amount: 20,
    };
    await post(base + '/tax-register', evidence, invitee).expect(201);
    await post(base + '/tax-register', evidence, invitee).expect(409);
    const period = () =>
      get(base + '/tax-register?month=' + month, invitee).expect(200);
    const { body: register } = await period();
    assert.equal(register.records.length, 1);
    assert.equal(
      register.documents.find((r: any) => r.number === sale.documentNumber)
        .account,
      '2102',
    );
    assert.equal(
      register.documents.find((r: any) => r.number === purchase.documentNumber)
        .posted,
      100,
    );
    await sales.createSaleReturn(owner.id, companyId, sale.id);
    assert.equal(
      (await period()).body.documents
        .filter((r: any) => r.side === 'keluaran')
        .reduce((n: number, r: any) => n + r.posted, 0),
      0,
    );
    await http
      .delete(base + '/members/' + invitee.id)
      .set('Authorization', token(owner))
      .expect(200);
    await get(base + '/products', invitee).expect(403);
    const report = (path: string, u = owner) =>
      get(base + '/reports/' + path + '?month=' + month, u);
    await report('insights').expect(200);
    await report('trends').expect(403);
    for (const planId of ['professional', 'premium']) {
      await db.plan.upsert({
        where: { id: planId },
        update: {},
        create: {
          id: planId,
          name: planId,
          period: 'monthly',
          price: 1,
          currency: 'IDR',
          features: [],
        },
      });
      await db.subscription.update({ where: { companyId }, data: { planId } });
      const trend = await report('trends').expect(200);
      assert.equal(trend.body.length, 12);
      const draft = await report('audit-draft').expect(200);
      assert.ok(draft.body.debit > 0);
      assert.equal(draft.body.debit, draft.body.credit);
      assert.equal(draft.body.profit, trend.body[11].profit);
      await report('forecast').expect(planId === 'premium' ? 200 : 403);
      await report('advanced').expect(planId === 'premium' ? 200 : 403);
      await report('advanced', other).expect(403);
      await post(base + '/reports/consultation', {
        question: 'How to prepare financial statements?',
      }).expect(planId === 'premium' ? 503 : 403);
    }
    await get(base + '/reports/trends?month=2026-13').expect(400);
    const password = 'Valid123!' + randomUUID();
    await db.user.update({
      where: { id: other.id },
      data: { password: await bcrypt.hash(password, 4) },
    });
    const credentials = { email: other.email, password };
    await http.post('/auth/login').send(credentials).expect(201);
    assert.equal(
      (await get('/auth/history', other).expect(200)).body.length,
      1,
    );
    assert.equal((await get('/auth/history').expect(200)).body.length, 0);
    await post(
      '/auth/deactivate',
      { password: 'wrong', confirmation: 'NONAKTIF' },
      other,
    ).expect(409);
    const bearer = token(other);
    await post(
      '/auth/deactivate',
      { password, confirmation: 'NONAKTIF' },
      other,
    ).expect(201);
    await http.get('/auth/history').set('Authorization', bearer).expect(401);
    await http.post('/auth/login').send(credentials).expect(401);
    console.log('Plan access, ledger analysis and account controls passed');
    console.log(
      'Company access, invites, atomic imports, VAT journals, returns and withholding passed',
    );
  } finally {
    await app.close();
  }
}
void test().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
