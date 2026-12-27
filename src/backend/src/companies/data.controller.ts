import {
  BadRequestException,
  Body,
  Controller,
  ConflictException,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  isEmail,
} from 'class-validator';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PlanGuard } from '../common/plan/plan.guard';
import { PlanRequired } from '../common/plan/plan-required.decorator';
import { ProductsService } from '../products/products.service';
import { OpeningBalanceItemsService } from '../opening-balance-items/opening-balance-items.service';
import { DEFAULT_ACCOUNTS } from '../accounts/accounts.defaults';

const columns = {
  accounts: ['kode', 'nama', 'jenis', 'saldo_normal'],
  products: [
    'kode',
    'nama',
    'jenis',
    'satuan',
    'harga_beli',
    'harga_jual',
    'stok',
  ],
  customers: ['nama', 'jenis', 'email', 'telepon', 'alamat', 'npwp'],
  suppliers: ['nama', 'jenis', 'email', 'telepon', 'alamat', 'npwp'],
  opening: ['kode_akun', 'tanggal', 'jumlah', 'keterangan'],
};
class Batch {
  @IsIn(Object.keys(columns)) dataset!: keyof typeof columns;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(250) rows!: string[][];
}
class Preview extends Error {}
const check = (condition: unknown, message: string) => {
  if (!condition) throw new BadRequestException(message);
};
function integer(value: string) {
  check(
    /^\d+$/.test(value) && Number(value) <= 2147483647,
    'Gunakan bilangan bulat positif atau nol',
  );
  return Number(value);
}
@UseGuards(JwtAuthGuard, PlanGuard)
@PlanRequired('business')
@Controller('companies/:companyId/data')
export class DataController {
  constructor(
    private db: PrismaService,
    private products: ProductsService,
    private opening: OpeningBalanceItemsService,
  ) {}
  @Get()
  async export(@Param('companyId') companyId: string) {
    const where = { companyId };
    const [accounts, products, customers, suppliers, opening, history] =
      await this.db.$transaction(
        [
          this.db.account.findMany({ where, orderBy: { code: 'asc' } }),
          this.db.product.findMany({ where }),
          this.db.customer.findMany({ where }),
          this.db.supplier.findMany({ where }),
          this.db.openingBalanceItem.findMany({
            where,
            include: { account: true },
          }),
          this.db.importBatch.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            take: 20,
            select: { dataset: true, count: true, createdAt: true },
          }),
        ],
        { isolationLevel: 'RepeatableRead' },
      );
    const contact = (a: (typeof customers)[number]) => [
      a.name,
      a.type,
      a.email ?? '',
      a.phone ?? '',
      a.address ?? '',
      a.npwp ?? '',
    ];
    const verified = Date.parse(process.env.LAST_VERIFIED_BACKUP_AT ?? '');
    return {
      verifiedBackupAt: verified > 0 && verified <= Date.now() ? new Date(verified).toISOString() : null,
      columns,
      history,
      rows: {
        accounts: accounts.map((a) => [
          a.code,
          a.name,
          a.type,
          a.normalBalance,
        ]),
        products: products.map((a) => [
          a.code ?? '',
          a.name,
          a.type,
          a.unit,
          a.buyPrice,
          a.price,
          a.stock,
        ]),
        customers: customers.map(contact),
        suppliers: suppliers.map(contact),
        opening: opening.map((a) => [
          a.account.code,
          a.asOfDate.toISOString().slice(0, 10),
          a.amount,
          a.memo ?? '',
        ]),
      },
    };
  }
  @Post(':mode')
  async load(
    @Req() req: { user: { sub: string } },
    @Param('companyId') companyId: string,
    @Param('mode') mode: string,
    @Body() dto: Batch,
  ) {
    check(['preview', 'import'].includes(mode), 'Mode tidak valid');
    const { dataset, rows } = dto,
      actor = req.user.sub;
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([dataset, rows]))
      .digest('hex');
    let index = -1;
    try {
      await this.db.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM "Company" WHERE id=${companyId} FOR UPDATE`;
          await tx.importBatch.create({
            data: {
              companyId,
              actor,
              dataset,
              fingerprint,
              count: rows.length,
            },
          });
          if (dataset === 'opening')
            await tx.account.createMany({
              data: DEFAULT_ACCOUNTS.map((a) => ({ ...a, companyId })),
              skipDuplicates: true,
            });
          for (const row of rows) {
            index++;
            check(
              Array.isArray(row) &&
                row.length === columns[dataset].length &&
                row.every((v) => typeof v === 'string' && v.length <= 300),
              'Kolom tidak sesuai',
            );
            const [a, b, c, d, e, f, g] = row;
            check(a && b, 'Dua kolom pertama wajib diisi');
            if (dataset === 'accounts') {
              check(
                /^[0-9]{4,12}$/.test(a) &&
                  !DEFAULT_ACCOUNTS.some((v) => v.code === a),
                'Kode akun tidak valid atau dicadangkan',
              );
              check(
                ['asset', 'liability', 'equity', 'revenue', 'expense'].includes(
                  c,
                ) && ['debit', 'credit'].includes(d),
                'Jenis atau saldo normal tidak valid',
              );
              await tx.account.create({
                data: {
                  companyId,
                  code: a,
                  name: b,
                  type: c,
                  normalBalance: d,
                },
              });
            } else if (dataset === 'products') {
              const code = a.toUpperCase();
              check(
                ['barang', 'jasa'].includes(c) &&
                  [
                    'pcs',
                    'box',
                    'gr',
                    'kg',
                    'liter',
                    'meter',
                    'unit',
                    'lusin',
                    'rim',
                    'lainnya',
                  ].includes(d),
                'Jenis atau satuan produk tidak valid',
              );
              check(
                !(await tx.product.findFirst({
                  where: {
                    companyId,
                    code: { equals: code, mode: 'insensitive' },
                  },
                })),
                'Kode produk sudah digunakan',
              );
              if (integer(g) > 0)
                check(
                  !(await tx.openingBalanceItem.count({
                    where: { companyId, account: { code: '1201' } },
                  })),
                  'Saldo awal persediaan sudah dicatat',
                );
              await this.products.createWithinTx(
                tx,
                actor,
                companyId,
                {
                  code,
                  name: b,
                  type: c,
                  unit: d,
                  buyPrice: integer(e),
                  price: integer(f),
                  stock: integer(g),
                },
                code,
              );
            } else if (dataset === 'opening') {
              const date = new Date(b + 'T00:00:00Z');
              check(
                /^\d{4}-\d\d-\d\d$/.test(b) &&
                  Number.isFinite(+date) &&
                  date.toISOString().slice(0, 10) === b,
                'Tanggal tidak valid',
              );
              const account = await tx.account.findFirst({
                where: { companyId, code: a },
              });
              if (
                !account ||
                !['asset', 'liability', 'equity'].includes(account.type)
              )
                throw new BadRequestException('Akun saldo awal tidak valid');
              check(
                a !== '1201' ||
                  !(await tx.product.count({
                    where: { companyId, stock: { gt: 0 } },
                  })),
                'Persediaan telah dicatat melalui produk',
              );
              const amount = integer(c);
              check(
                amount > 0 &&
                  !(await tx.openingBalanceItem.count({
                    where: {
                      companyId,
                      accountId: account.id,
                      asOfDate: { gte: date, lt: new Date(+date + 86400000) },
                    },
                  })),
                'Jumlah nol atau saldo akun pada tanggal ini sudah ada',
              );
              await this.opening.createWithinTx(tx, companyId, {
                kind: account.type,
                accountId: account.id,
                asOfDate: date,
                amount,
                memo: d,
              });
            } else {
              check(
                ['individu', 'perusahaan', 'lainnya'].includes(b) &&
                  (!c || isEmail(c)),
                'Jenis kontak atau email tidak valid',
              );
              const where = {
                companyId,
                name: { equals: a, mode: 'insensitive' as const },
              };
              const existing =
                dataset === 'customers'
                  ? await tx.customer.findFirst({ where })
                  : await tx.supplier.findFirst({ where });
              check(!existing, 'Nama kontak sudah ada');
              const data = {
                companyId,
                name: a,
                type: b,
                email: c || null,
                phone: d || null,
                address: e || null,
                npwp: f || null,
              };
              if (dataset === 'customers') await tx.customer.create({ data });
              else await tx.supplier.create({ data });
            }
          }
          if (mode === 'preview') throw new Preview();
        },
        { timeout: 30000 },
      );
    } catch (err) {
      if (err instanceof Preview) return { count: rows.length, preview: true };
      if ((err as { code?: string }).code === 'P2002')
        throw new ConflictException(
          index < 0
            ? 'Berkas ini sudah diimpor'
            : 'Baris ' + (index + 2) + ' sudah ada',
        );
      if (err instanceof BadRequestException)
        throw new BadRequestException(
          'Baris ' + (index + 2) + ' · ' + err.message,
        );
      throw err;
    }
    return { count: rows.length, preview: false };
  }
}
