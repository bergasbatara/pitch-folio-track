import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { CreateOpeningBalanceItemDto } from "./dto/create-opening-balance-item.dto";
import { UpdateOpeningBalanceItemDto } from "./dto/update-opening-balance-item.dto";

import { DEFAULT_ACCOUNT_CODES } from "../accounts/accounts.defaults";

const PERANTARA_CODE = DEFAULT_ACCOUNT_CODES.openingBalanceSuspense;
const PERANTARA_NAME = "Saldo Awal Sementara";
const JOURNAL_SOURCE = "opening_balance_item_le";

@Injectable()
export class OpeningBalanceItemsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string, companyId: string) {
    await this.assertMember(userId, companyId);
    return this.prisma.openingBalanceItem.findMany({
      where: { companyId },
      include: {
        account: { select: { id: true, code: true, name: true, type: true } },
      },
      orderBy: [{ asOfDate: "desc" }, { createdAt: "desc" }],
    });
  }

  async create(userId: string, companyId: string, dto: CreateOpeningBalanceItemDto) {
    await this.assertOwner(userId, companyId);
    return this.prisma.$transaction(tx=>this.createWithinTx(tx,companyId,dto));
  }

  async createWithinTx(tx: Prisma.TransactionClient,companyId:string,dto:CreateOpeningBalanceItemDto){
    const asOfDate = dto.asOfDate ?? new Date();
    const memo = dto.memo?.trim() || this.defaultMemo(dto.kind);

      await this.assertOpen(tx, companyId, asOfDate);
      const account = await this.getAccount(tx, companyId, dto.accountId);
      this.assertKindMatchesAccount(dto.kind, account.type);
      const perantara = await this.ensurePerantaraAccount(tx, companyId);

      const created = await tx.openingBalanceItem.create({
        data: {
          companyId,
          kind: dto.kind as any,
          accountId: dto.accountId,
          asOfDate,
          amount: dto.amount,
          memo,
        },
      });

      const entry = await tx.journalEntry.create({
        data: {
          companyId,
          date: asOfDate,
          memo,
          source: JOURNAL_SOURCE,
          sourceId: created.id,
          status: "posted",
        },
      });

      await tx.journalLine.createMany({
        data: this.lines(entry.id, account, perantara.id, dto.amount, memo),
      });

      return tx.openingBalanceItem.update({
        where: { id: created.id },
        data: { journalEntryId: entry.id },
        include: { account: { select: { id: true, code: true, name: true, type: true } } },
      });
  }

  async update(userId: string, companyId: string, itemId: string, dto: UpdateOpeningBalanceItemDto) {
    await this.assertOwner(userId, companyId);

    return this.prisma.$transaction(async (tx) => {
      return this.updateWithinTx(tx, companyId, itemId, dto);
    });
  }

  private async updateWithinTx(
    tx: Prisma.TransactionClient,
    companyId: string,
    itemId: string,
    dto: UpdateOpeningBalanceItemDto,
  ) {
    const existing = await tx.openingBalanceItem.findFirst({ where: { id: itemId, companyId } });
      if (!existing) throw new NotFoundException("Opening balance item not found");

      const nextKind = (dto.kind ?? existing.kind) as string;
      const nextAccountId = dto.accountId ?? existing.accountId;
      const nextAsOfDate = dto.asOfDate ?? existing.asOfDate;
      await this.assertOpen(tx, companyId, existing.asOfDate, nextAsOfDate);
      const nextAmount = dto.amount ?? existing.amount;
      const nextMemo =
        dto.memo !== undefined
          ? dto.memo.trim()
          : existing.memo ?? this.defaultMemo(nextKind);

      const account = await this.getAccount(tx, companyId, nextAccountId);
      this.assertKindMatchesAccount(nextKind, account.type);
      const perantara = await this.ensurePerantaraAccount(tx, companyId);

      const updatedItem = await tx.openingBalanceItem.update({
        where: { id: existing.id },
        data: {
          kind: nextKind as any,
          accountId: nextAccountId,
          asOfDate: nextAsOfDate,
          amount: nextAmount,
          memo: nextMemo,
        },
        include: { account: { select: { id: true, code: true, name: true, type: true } } },
      });

      const journalEntryId = existing.journalEntryId;
      if (!journalEntryId) {
        // Shouldn't happen for this feature, but keep it resilient.
        const entry = await tx.journalEntry.create({
          data: {
            companyId,
            date: nextAsOfDate,
            memo: nextMemo,
            source: JOURNAL_SOURCE,
            sourceId: existing.id,
            status: "posted",
          },
        });
        await tx.journalLine.createMany({
          data: this.lines(entry.id, account, perantara.id, nextAmount, nextMemo),
        });
        return tx.openingBalanceItem.update({
          where: { id: existing.id },
          data: { journalEntryId: entry.id },
          include: { account: { select: { id: true, code: true, name: true, type: true } } },
        });
      }

      await tx.journalEntry.update({
        where: { id: journalEntryId },
        data: { date: nextAsOfDate, memo: nextMemo, status: "posted", source: JOURNAL_SOURCE, sourceId: existing.id },
      });
      await tx.journalLine.deleteMany({ where: { entryId: journalEntryId } });
      await tx.journalLine.createMany({
        data: this.lines(journalEntryId, account, perantara.id, nextAmount, nextMemo),
      });

      return updatedItem;
  }

  async remove(userId: string, companyId: string, itemId: string) {
    await this.assertOwner(userId, companyId);
    const item = await this.prisma.openingBalanceItem.findFirst({ where: { id: itemId, companyId } });
    if (!item) throw new NotFoundException("Opening balance item not found");

    await this.prisma.$transaction(async (tx) => {
      await this.assertOpen(tx, companyId, item.asOfDate);
      if (item.journalEntryId) {
        await tx.journalEntry.delete({ where: { id: item.journalEntryId } });
      }
      await tx.openingBalanceItem.delete({ where: { id: item.id } });
    });

    return { success: true };
  }

  private async getAccount(tx: Prisma.TransactionClient, companyId: string, accountId: string) {
    const account = await tx.account.findFirst({
      where: { id: accountId, companyId },
      select: { id: true, code: true, name: true, type: true, normalBalance: true },
    });
    if (!account) throw new BadRequestException("Account not found");
    if (account.code === PERANTARA_CODE) throw new BadRequestException("3999 adalah akun penyeimbang otomatis");
    return account;
  }

  private defaultMemo(kind: string) {
    return "Saldo Awal " + (kind === "asset" ? "Aset" : kind === "equity" ? "Ekuitas" : "Liabilitas");
  }

  private async assertOpen(tx: Prisma.TransactionClient, companyId: string, ...dates: Date[]) {
    const company = await tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { closedThrough: true } });
    if (!company.closedThrough) return;
    const end = new Date(company.closedThrough);
    end.setUTCHours(23, 59, 59, 999);
    if (dates.some(date => date <= end)) throw new BadRequestException("Periode akuntansi sudah ditutup");
  }

  private lines(entryId: string, account: { id: string; normalBalance: string }, suspenseId: string, amount: number, memo: string) {
    const debit = account.normalBalance === "debit" ? amount : 0;
    const credit = amount - debit;
    return [
      { entryId, accountId: suspenseId, debit: credit, credit: debit, memo: "Penyeimbang Saldo Awal" },
      { entryId, accountId: account.id, debit, credit, memo },
    ];
  }

  private assertKindMatchesAccount(kind: string, accountType: string) {
    if (kind !== accountType || !["asset", "liability", "equity"].includes(kind)) {
      throw new BadRequestException("Jenis saldo awal tidak sesuai dengan akun");
    }
  }

  private async ensurePerantaraAccount(tx: Prisma.TransactionClient, companyId: string) {
    const existing = await tx.account.findFirst({ where: { companyId, code: PERANTARA_CODE } });
    if (existing && (existing.type !== "equity" || !existing.isSystem)) {
      throw new BadRequestException("Periksa pemetaan akun sistem 3999");
    }
    if (existing) return existing;
    return tx.account.create({
      data: {
        companyId,
        code: PERANTARA_CODE,
        name: PERANTARA_NAME,
        type: "equity",
        normalBalance: "debit",
        isSystem: true,
      },
    });
  }

  private async assertMember(userId: string, companyId: string) {
    const membership = await this.prisma.companyMember.findUnique({
      where: { userId_companyId: { userId, companyId } },
    });
    if (!membership) throw new ForbiddenException("Not a member of this company");
    return membership;
  }

  private async assertOwner(userId: string, companyId: string) {
    const membership = await this.prisma.companyMember.findUnique({
      where: { userId_companyId: { userId, companyId } },
    });
    if (!membership || membership.role !== "owner") throw new ForbiddenException("Owner role required");
    return membership;
  }
}
