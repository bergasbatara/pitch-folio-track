import {
  ArrayUnique,
  ArrayMinSize,
  ArrayMaxSize,
  IsArray,
} from 'class-validator';
import { nextDocumentNumber } from '../common/trade-document';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PlanGuard } from '../common/plan/plan.guard';
import { PlanRequired } from '../common/plan/plan-required.decorator';
import { changeInventory, postInventory } from '../common/inventory';
import { isCashAccount } from '../accounts/accounts.defaults';

type Request = { user: { sub: string } };
class StockInput {
  @IsIn(['count', 'transfer', 'settings']) action!: string;
  @IsDateString() version!: string;
  @IsInt() @Min(0) @Max(2147483647) quantity!: number;
  @IsString() @Length(1, 120) reason!: string;
  @IsOptional() @IsString() @Length(1, 64) barcode?: string;
  @IsOptional() @IsIn(['out', 'in']) direction?: string;
  @IsOptional() @IsInt() @Min(1) @Max(2147483647) unitCost?: number;
}
class BundleInput {
  @IsArray()
  @ArrayUnique()
  @ArrayMinSize(2)
  @ArrayMaxSize(100)
  @IsString({ each: true })
  ids!: string[];
}
class MatchInput {
  @IsString() @Length(1, 100) lineId!: string;
  @IsString() @Length(1, 100) accountId!: string;
  @IsString() @Length(1, 200) reference!: string;
  @IsString() @Length(1, 300) description!: string;
  @IsInt() @Min(-2147483647) @Max(2147483647) amount!: number;
  @IsDateString({ strict: true }) @Matches(/^\d{4}-\d\d-\d\d$/) date!: string;
}

@UseGuards(JwtAuthGuard, PlanGuard)
@PlanRequired('business')
@Controller('companies/:companyId/operations')
export class OperationsController {
  constructor(private readonly db: PrismaService) {}

  private async member(req: Request, companyId: string, owner = false) {
    const userId = req.user.sub;
    const m = await this.db.companyMember.findUnique({
      where: { userId_companyId: { companyId, userId } },
    });
    if (!m || (owner && m.role !== 'owner'))
      throw new ForbiddenException('Akses ditolak');
    return userId;
  }

  @Get('stock')
  async stock(@Req() req: Request, @Param('companyId') companyId: string) {
    await this.member(req, companyId);
    return this.db.product.findMany({
      where: { companyId, type: { not: 'jasa' } },
      orderBy: { name: 'asc' },
      include: { stockEvents: { orderBy: { id: 'desc' } } },
    });
  }

  @Post('stock/:id')
  async adjust(
    @Req() req: Request,
    @Param('companyId') companyId: string,
    @Param('id') id: string,
    @Body() dto: StockInput,
  ) {
    const actor = await this.member(req, companyId, true);
    try {
      return await this.db.$transaction(async (tx) => {
        const date = new Date();
        const [company] = await tx.$queryRaw<
          { closedThrough: Date | null }[]
        >`SELECT "closedThrough" FROM "Company" WHERE id=${companyId} FOR SHARE`;
        await tx.$queryRaw`SELECT id FROM "Product" WHERE id=${id} AND "companyId"=${companyId} FOR UPDATE`;
        const p = await tx.product.findFirst({
          where: { companyId, id, type: { not: 'jasa' } },
        });
        if (!p || p.updatedAt.toISOString() !== dto.version)
          throw new ConflictException(
            'Stok berubah. Perbarui data terlebih dahulu.',
          );
        if (dto.action === 'settings') {
          return tx.product.update({
            where: { id },
            data: { barcode: dto.barcode ?? null, minimumStock: dto.quantity },
          });
        }
        if (
          company.closedThrough &&
          date.toISOString().slice(0, 10) <=
            company.closedThrough.toISOString().slice(0, 10)
        ) {
          throw new BadRequestException('Periode ditutup');
        }
        if (
          (p.inventoryValue == null && p.stock) ||
          (p.inventoryAsOf &&
            p.inventoryAsOf.toISOString().slice(0, 10) >
              date.toISOString().slice(0, 10))
        ) {
          throw new BadRequestException(
            'Periksa nilai persediaan dan tanggal mutasi terakhir',
          );
        }
        const value = p.inventoryValue ?? new Prisma.Decimal(0);
        const locations = p.warehouses as { name: string; quantity: number }[];
        const available =
          p.stock - locations.reduce((sum, w) => sum + w.quantity, 0);
        if (dto.action === 'transfer') {
          const name = dto.reason.trim();
          if (
            !name ||
            name.toLowerCase() === 'utama' ||
            !dto.direction ||
            !dto.quantity
          )
            throw new BadRequestException('Pilih gudang lain dan isi jumlah');
          const row = locations.find(
            (w) => w.name.toLowerCase() === name.toLowerCase(),
          ) ?? { name, quantity: 0 };
          const delta = dto.direction === 'out' ? dto.quantity : -dto.quantity;
          if (delta > available || row.quantity + delta < 0)
            throw new BadRequestException('Stok gudang tidak cukup');
          if (!locations.includes(row)) locations.push(row);
          row.quantity += delta;
          const route =
            delta > 0 ? 'Utama → ' + row.name : row.name + ' → Utama';
          return tx.product.update({
            where: { id },
            data: {
              warehouses: locations.filter((w) => w.quantity),
              inventoryAsOf: date,
              stockEvents: {
                create: {
                  date,
                  actor,
                  reason: route + ' · ' + dto.quantity,
                  quantity: 0,
                  balance: p.stock,
                  valueChange: 0,
                  value,
                },
              },
            },
          });
        }
        const delta = dto.quantity - available;
        if (!delta)
          return tx.product.update({
            where: { id },
            data: {
              inventoryAsOf: date,
              stockEvents: {
                create: {
                  date,
                  actor,
                  reason: 'Opname sesuai · ' + dto.reason,
                  quantity: 0,
                  balance: p.stock,
                  valueChange: 0,
                  value,
                },
              },
            },
          });
        const cost =
          delta > 0 && !p.stock ? (dto.unitCost ?? p.buyPrice) : undefined;
        if (cost === 0) throw new BadRequestException('Isi biaya per unit');
        const reason = 'Opname ' + p.name + ' · ' + dto.reason;
        const amount = await changeInventory(
          tx,
          companyId,
          id,
          date,
          delta,
          cost == null ? undefined : cost * delta,
          reason,
          actor,
        );
        if (!amount)
          throw new BadRequestException('Nilai penyesuaian harus positif');
        await postInventory(
          tx,
          companyId,
          randomUUID(),
          date,
          amount,
          delta > 0 ? 'stock_gain' : 'stock_loss',
          reason,
        );
        return { success: true };
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        throw new ConflictException('Barcode telah digunakan');
      throw e;
    }
  }

  @Post('documents/bundle')
  async bundle(
    @Req() req: Request,
    @Param('companyId') companyId: string,
    @Body() dto: BundleInput,
  ) {
    await this.member(req, companyId, true);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Sale" WHERE "companyId"=${companyId} AND id IN (${Prisma.join(dto.ids)}) ORDER BY id FOR UPDATE`;
      const sales = await tx.sale.findMany({
        where: {
          companyId,
          id: { in: dto.ids },
          transactionType: 'sale',
          status: 'posted',
          billingNumber: null,
          corrections: { none: {} },
          customerId: { not: null },
        },
        include: { product: { select: { name: true } }, receivable: true },
      });
      const first = sales[0];
      if (
        !first ||
        sales.length !== dto.ids.length ||
        sales.some(
          (s) =>
            s.customerId !== first.customerId ||
            s.soldAt.toISOString().slice(0, 10) !==
              first.soldAt.toISOString().slice(0, 10) ||
            s.settlementType !== first.settlementType ||
            s.dueDate?.getTime() !== first.dueDate?.getTime() ||
            (s.settlementType !== 'cash' &&
              (!s.receivable ||
                s.receivable.status === 'voided' ||
                s.receivable.amount !== s.totalPrice)),
        )
      ) {
        throw new BadRequestException(
          'Pilih transaksi aktif untuk pelanggan, tanggal, metode dan jatuh tempo yang sama.',
        );
      }
      const billingNumber = await nextDocumentNumber(
        tx,
        companyId,
        'FAG',
        new Date(),
      );
      for (const sale of sales)
        await tx.sale.update({
          where: { id: sale.id },
          data: { billingNumber, billingItem: sale.product.name },
        });
      return { billingNumber };
    });
  }

  @Get('documents')
  async documents(@Req() req: Request, @Param('companyId') companyId: string) {
    await this.member(req, companyId);
    const where = { companyId };
    const [sales, purchases, receivables, payables, payments] =
      await this.db.$transaction(
        [
          this.db.sale.findMany({
            where: { ...where, status: { not: 'draft' } },
            include: { product: { select: { name: true } } },
          }),
          this.db.purchase.findMany({
            where: { ...where, status: { not: 'draft' } },
          }),
          this.db.receivable.findMany({ where }),
          this.db.payable.findMany({ where }),
          this.db.journalEntry.findMany({
            where: {
              companyId,
              status: 'posted',
              source: { in: ['receivable_payment', 'payable_payment'] },
            },
            orderBy: { date: 'asc' },
            include: {
              lines: {
                include: {
                  account: { select: { code: true, name: true, type: true } },
                },
              },
            },
          }),
        ],
        { isolationLevel: 'RepeatableRead' },
      );
    return {
      sales,
      purchases,
      receivables,
      payables,
      payments: payments.flatMap((e) =>
        e.lines
          .filter((l) => isCashAccount(l.account))
          .map((l) => ({
            id: e.id,
            source: e.source,
            bill: e.sourceId,
            date: e.date,
            account: l.account.name,
            amount:
              e.source === 'receivable_payment'
                ? l.debit - l.credit
                : l.credit - l.debit,
          })),
      ),
    };
  }

  @Get('bank')
  async matches(@Req() req: Request, @Param('companyId') companyId: string) {
    await this.member(req, companyId);
    return this.db.bankMatch.findMany({
      where: { companyId },
      orderBy: { date: 'desc' },
    });
  }

  @Post('bank')
  async match(
    @Req() req: Request,
    @Param('companyId') companyId: string,
    @Body() dto: MatchInput,
  ) {
    const actor = await this.member(req, companyId, true);
    const { lineId, accountId, amount, description, reference } = dto;
    const date = new Date(dto.date);
    try {
      return await this.db.$transaction(async (tx) => {
        const line = await tx.journalLine.findFirst({
          where: {
            id: lineId,
            accountId,
            account: { companyId },
            entry: { companyId, status: 'posted' },
          },
          include: { account: true, entry: true },
        });
        if (
          !line ||
          !amount ||
          !isCashAccount(line.account) ||
          line.account.code === '1001' ||
          line.debit - line.credit !== amount ||
          Math.abs(
            Date.parse(line.entry.date.toISOString().slice(0, 10)) -
              date.getTime(),
          ) >
            7 * 86400000
        ) {
          throw new BadRequestException(
            'Periksa rekening, nominal dan tanggal jurnal (maksimal 7 hari)',
          );
        }
        return tx.bankMatch.create({
          data: {
            actor,
            companyId,
            lineId,
            accountId,
            amount,
            date,
            description,
            statementKey: dto.date + '|' + reference,
          },
        });
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2002', 'P2003'].includes(e.code)
      )
        throw new ConflictException(
          'Mutasi atau jurnal sudah dicocokkan atau berubah',
        );
      throw e;
    }
  }

  @Delete('bank/:lineId')
  async unlink(
    @Req() req: Request,
    @Param('companyId') companyId: string,
    @Param('lineId') lineId: string,
  ) {
    await this.member(req, companyId, true);
    return this.db.bankMatch.deleteMany({ where: { companyId, lineId } });
  }
}
