import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsString, Length } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PlanGuard } from '../common/plan/plan.guard';
import { PlanRequired } from '../common/plan/plan-required.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { isCashAccount } from '../accounts/accounts.defaults';

class Question {
  @IsString() @Length(12, 1500) question!: string;
}
type Movement = {
  month: string;
  code: string;
  name: string;
  type: string;
  debit: number;
  credit: number;
};
@UseGuards(JwtAuthGuard, PlanGuard)
@Controller('companies/:companyId/reports')
export class AnalyticsController {
  constructor(
    private db: PrismaService,
    private mail: MailService,
  ) {}

  @Get('insights')
  @PlanRequired('business')
  insights(@Param('companyId') id: string, @Query('month') month: string) {
    return this.series(id, month, 2, false);
  }

  @Get('trends')
  @PlanRequired('professional')
  trends(@Param('companyId') id: string, @Query('month') month: string) {
    return this.series(id, month, 12, false);
  }

  @Get('audit-draft')
  @PlanRequired('professional')
  async draft(@Param('companyId') id: string, @Query('month') month: string) {
    const [summary] = await this.series(id, month, 1, true);
    return summary;
  }

  @Get('advanced')
  @PlanRequired('premium')
  advanced(@Param('companyId') id: string, @Query('month') month: string) {
    return this.series(id, month, 12, true);
  }

  @Get('forecast')
  @PlanRequired('premium')
  forecast(@Param('companyId') id: string, @Query('month') month: string) {
    return this.series(id, month, 3, false);
  }

  @Post('consultation')
  @PlanRequired('premium')
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  async consult(
    @Param('companyId') id: string,
    @Req() req: { user: { sub: string } },
    @Body() body: Question,
  ) {
    const user = await this.db.user.findUniqueOrThrow({
      where: { id: req.user.sub },
      select: { email: true },
    });
    const sent = await this.mail
      .consult(id, user.email, body.question)
      .catch(() => false);
    if (!sent)
      throw new ServiceUnavailableException(
        'Pesan belum terkirim. Hubungi pengelola untuk memeriksa layanan konsultasi.',
      );
    return { sent: true };
  }

  private async series(
    id: string,
    month: string,
    count: number,
    detail: boolean,
  ) {
    if (typeof month !== 'string' || !/^20\d\d-(0[1-9]|1[0-2])$/.test(month))
      throw new BadRequestException('Bulan tidak valid');
    const end = new Date(month + '-01T00:00:00Z');
    end.setUTCMonth(end.getUTCMonth() + 1);
    const start = new Date(end);
    start.setUTCMonth(start.getUTCMonth() - count);
    const rows = await this.db.$queryRaw<Movement[]>`
SELECT to_char(e.date,'YYYY-MM') AS month, a.code,a.name,a.type,
sum(l.debit)::float8 AS debit,sum(l.credit)::float8 AS credit
FROM "JournalEntry" e JOIN "JournalLine" l ON l."entryId"=e.id
JOIN "Account" a ON a.id=l."accountId" AND a."companyId"=e."companyId"
WHERE e."companyId"=${id} AND e.status='posted' AND e.date>=${start} AND e.date<${end}
GROUP BY 1,a.code,a.name,a.type ORDER BY 1,a.code`;
    return Array.from({ length: count }, (_, i) => {
      const date = new Date(start);
      date.setUTCMonth(date.getUTCMonth() + i);
      const key = date.toISOString().slice(0, 7);
      const accounts = rows.filter((r) => r.month === key);
      let revenue = 0,
        expense = 0,
        cash = 0,
        debit = 0,
        credit = 0;
      for (const a of accounts) {
        const net = a.debit - a.credit;
        if (a.type === 'revenue') revenue -= net;
        if (a.type === 'expense') expense += net;
        if (isCashAccount(a)) cash += net;
        debit += a.debit;
        credit += a.credit;
      }
      return {
        month: key,
        active: !!accounts.length,
        revenue,
        expense,
        cash,
        profit: revenue - expense,
        ...(detail ? { accounts, debit, credit } : {}),
      };
    });
  }
}
