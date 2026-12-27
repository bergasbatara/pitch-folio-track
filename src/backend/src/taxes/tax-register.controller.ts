import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PlanGuard } from '../common/plan/plan.guard';
import { PlanRequired } from '../common/plan/plan-required.decorator';

class Evidence {
  @IsDateString({ strict: true }) @Matches(/^\d{4}-\d\d-\d\d$/) date!: string;
  @IsString() @Length(1, 100) reference!: string;
  @IsString() @Length(1, 150) counterparty!: string;
  @IsString() @Length(1, 50) kind!: string;
  @IsIn(['incoming', 'outgoing']) direction!: string;
  @IsInt() @Min(1) @Max(2147483647) base!: number;
  @IsInt() @Min(1) @Max(2147483647) amount!: number;
}
@UseGuards(JwtAuthGuard, PlanGuard)
@PlanRequired('business')
@Controller('companies/:companyId/tax-register')
export class TaxRegisterController {
  constructor(private db: PrismaService) {}
  @Post()
  async record(
    @Req() req: { user: { sub: string } },
    @Param('companyId') companyId: string,
    @Body() dto: Evidence,
  ) {
    if (dto.amount > dto.base)
      throw new BadRequestException('Potongan melebihi dasar pemotongan');
    const date = new Date(dto.date);
    try {
      return await this.db.$transaction(async (tx) => {
        const [company] = await tx.$queryRaw<
          { closedThrough: Date | null }[]
        >`SELECT "closedThrough" FROM "Company" WHERE id=${companyId} FOR SHARE`;
        if (company.closedThrough && date <= company.closedThrough)
          throw new BadRequestException('Periode ditutup');
        return tx.withholdingRecord.create({
          data: { ...dto, actor: req.user.sub, companyId, date },
        });
      });
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002')
        throw new ConflictException('Nomor bukti sudah tercatat');
      throw e;
    }
  }
  @Get()
  async period(
    @Param('companyId') companyId: string,
    @Query('month') month: string,
  ) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
      throw new BadRequestException('Periode tidak valid');
    const gte = new Date(month + '-01T00:00:00Z'),
      lt = new Date(gte);
    lt.setUTCMonth(lt.getUTCMonth() + 1);
    const date = { gte, lt };
    const where = { companyId, taxAmount: { gt: 0 } };
    const contact = { select: { npwp: true, companyId: true } };
    const [sales, purchases, lines, records] = await this.db.$transaction(
      [
        this.db.sale.findMany({
          where: { ...where, soldAt: date, status: { not: 'draft' } },
          include: { receivable: true, customerRecord: contact, taxCode: true },
        }),
        this.db.purchase.findMany({
          where: { ...where, date, status: { not: 'draft' } },
          include: { payable: true, supplierRecord: contact, taxCode: true },
        }),
        this.db.journalLine.findMany({
          where: {
            entry: { companyId, status: 'posted', date },
            account: { companyId, code: { in: ['1102', '2101', '2102'] } },
          },
          include: { entry: true, account: true },
        }),
        this.db.withholdingRecord.findMany({
          where: { companyId, date },
          orderBy: { date: 'asc' },
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    const docs = [
      ...sales.map((s) => ({
        side: 'keluaran',
        date: s.soldAt,
        number: s.documentNumber,
        party: s.customerName,
        npwp:
          s.customerRecord?.companyId === companyId
            ? s.customerRecord.npwp
            : null,
        base: s.subtotalAmount,
        amount: s.taxAmount,
        rate: s.taxRate,
        code: s.taxCode?.code,
        sourceId: s.receivable?.id ?? s.id,
        sign: s.transactionType === 'sale' ? 1 : -1,
      })),
      ...purchases.map((p) => ({
        side: 'masukan',
        date: p.date,
        number: p.documentNumber,
        party: p.supplier,
        npwp:
          p.supplierRecord?.companyId === companyId
            ? p.supplierRecord.npwp
            : null,
        base: p.subtotalCost,
        amount: p.taxAmount,
        rate: p.taxRate,
        code: p.taxCode?.code,
        sourceId: p.payable?.id ?? p.id,
        sign: p.transactionType === 'purchase' ? 1 : -1,
      })),
    ];
    const bySource = new Map<string, typeof lines>();
    for (const line of lines) {
      const id = line.entry.sourceId;
      if (!id) continue;
      const group = bySource.get(id) ?? [];
      group.push(line);
      bySource.set(id, group);
    }
    const documents = docs.map((d) => {
      const outgoing = d.side === 'keluaran';
      const relevant = (bySource.get(d.sourceId) ?? []).filter((l) =>
        outgoing
          ? ['2101', '2102'].includes(l.account.code)
          : l.account.code === '1102',
      );
      const posted = relevant.reduce(
        (sum, l) => sum + (outgoing ? l.credit - l.debit : l.debit - l.credit),
        0,
      );
      const issues: string[] = [];
      const vat = /^(PPN|VAT)/i.test(d.code ?? '');
      if (!vat) issues.push('Periksa jenis pajak');
      if (d.sign * d.amount !== posted) issues.push('Selisih jurnal');
      if (!d.number || !d.party) issues.push('Identitas dokumen belum lengkap');
      if (!d.npwp || !/^\d{16}$/.test(d.npwp.replace(/[. -]/g, '')))
        issues.push('Periksa identitas pajak');
      if (Math.round((d.base * d.rate) / 100) !== d.amount)
        issues.push('Periksa perhitungan');
      return {
        ...d,
        posted,
        vat,
        account: relevant.map((l) => l.account.code).join(', '),
        issues,
        base: d.base * d.sign,
        amount: d.amount * d.sign,
      };
    });
    const settlements = lines
      .filter((l) => l.entry.source === 'tax_settlement')
      .reduce((n, l) => n + l.debit - l.credit, 0);
    return { documents, records, settlements };
  }
}
