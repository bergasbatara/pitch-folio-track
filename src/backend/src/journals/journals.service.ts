import { DEFAULT_ACCOUNT_CODES as codes, isCashAccount } from "../accounts/accounts.defaults";
import { nextDocumentNumber } from "../common/trade-document";
import { CashMovementDto } from "./dto/cash-movement.dto";

import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { CreateJournalEntryDto } from "./dto/create-journal-entry.dto";
import { UpdateJournalEntryDto } from "./dto/update-journal-entry.dto";
import type { JournalLineDto } from "./dto/journal-line.dto";

const cashSeries = { cash_in: "KM", cash_out: "KK", cash_transfer: "TR" };

@Injectable()
export class JournalsService {
  constructor(private readonly prisma: PrismaService) {}

  async listEntries(userId: string, companyId: string) {
    await this.assertMember(userId, companyId);
    const entries = await this.prisma.journalEntry.findMany({
      where: { companyId },
      include: {
        lines: {
          include: {
            account: { select: { id: true, code: true, name: true } },
          },
        },
      },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    });
    return this.describeEntries(companyId, entries);
  }

  async getEntry(userId: string, companyId: string, entryId: string) {
    await this.assertMember(userId, companyId);
    const entry = await this.prisma.journalEntry.findFirst({
      where: { id: entryId, companyId },
      include: {
        lines: {
          include: {
            account: { select: { id: true, code: true, name: true } },
          },
        },
      },
    });
    if (!entry) {
      throw new NotFoundException("Journal entry not found");
    }
    return (await this.describeEntries(companyId, [entry]))[0];
  }

  // Resolve generated legacy references on read without rewriting closed journals.
  private async describeEntries<T extends { memo: string | null; source: string | null; sourceId: string | null }>(
    companyId: string, entries: T[],
  ): Promise<T[]> {
    const legacy = entries.filter(e => e.sourceId && e.memo?.endsWith("#" + e.sourceId));
    const ids = (...sources: string[]) => [...new Set(legacy.filter(e => sources.includes(e.source ?? "")).map(e => e.sourceId!))];
    const sales = ids("sale", "sale_cost");
    const purchases = ids("purchase");
    const debts = ids("payable", "payable_payment");
    const claims = ids("receivable", "receivable_payment");
    const assets = ids("fixed_asset");
    const where = (list: string[]) => ({ companyId, id: { in: list } });
    const select = { id: true, documentNumber: true };
    const [sold, bought, payable, receivable, fixed] = await Promise.all([
      sales.length ? this.prisma.sale.findMany({where: where(sales), select}) : [],
      purchases.length ? this.prisma.purchase.findMany({where: where(purchases), select}) : [],
      debts.length ? this.prisma.payable.findMany({where: where(debts), select: {
        id: true, supplierName: true, purchase: {select: {documentNumber: true, companyId: true}},
      }}) : [],
      claims.length ? this.prisma.receivable.findMany({where: where(claims), select: {
        id: true, customerName: true, sale: {select: {documentNumber: true, companyId: true}},
      }}) : [],
      assets.length ? this.prisma.fixedAsset.findMany({where: where(assets), select: {id:true, name:true}}) : [],
    ]);
    const refs = new Map<string,string>();
    for (const row of [...sold,...bought]) if (row.documentNumber) refs.set(row.id, row.documentNumber);
    for (const row of payable) refs.set(row.id, (row.purchase?.companyId === companyId && row.purchase.documentNumber) || row.supplierName);
    for (const row of receivable) refs.set(row.id, (row.sale?.companyId === companyId && row.sale.documentNumber) || row.customerName);
    for (const row of fixed) refs.set(row.id, row.name);
    return entries.map(e => {
      if (!e.source || !e.sourceId || !e.memo) return e;
      if (e.source === "journal_reversal" && e.memo === "Reversal - " + e.sourceId) {
        return {...e, memo: "Pembalikan jurnal penyesuaian"};
      }
      if (!e.memo.endsWith("#" + e.sourceId) || !/^(Penjualan|Pembelian|HPP|Perolehan Aset|(?:Pembayaran )?(?:Piutang|Hutang|Utang)) #/i.test(e.memo)) return e;
      const label = e.memo.slice(0, -e.sourceId.length - 1).trim().replace("Hutang","Utang");
      return {...e, memo: label + " · " + (refs.get(e.sourceId) || "Dokumen lama")};
    });
  }

  async postCash(userId: string, companyId: string, dto: CashMovementDto) {
    await this.assertOwner(userId, companyId);
    const date = new Date(dto.date + "T12:00:00.000Z");
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== dto.date) {
      throw new BadRequestException("Tanggal tidak valid");
    }
    if (!Number.isInteger(dto.amount) || dto.amount < 1 || dto.amount > 2147483647 ||
        dto.cashAccountId === dto.otherAccountId || !dto.memo.trim()) {
      throw new BadRequestException("Periksa akun, keterangan, dan nominal");
    }
    return this.prisma.$transaction(async tx => {
      // Serialize retries and period close for this company, including the first request.
      const [company] = await tx.$queryRaw<{ closedThrough: Date | null }[]>`SELECT "closedThrough" FROM "Company" WHERE id = ${companyId} FOR UPDATE`;
      const include = { lines: { include: { account: { select: { id: true, code: true, name: true } } } } };
      const previous = await tx.journalEntry.findFirst({
        where: { companyId, sourceId: dto.requestId, source: { in: Object.keys(cashSeries) } }, include,
      });
      const incoming = dto.kind === "cash_in";
      const debitId = incoming ? dto.cashAccountId : dto.otherAccountId;
      const creditId = incoming ? dto.otherAccountId : dto.cashAccountId;
      if (previous) {
        if (previous.source !== dto.kind || previous.date.getTime() !== date.getTime() ||
            previous.memo?.split(" · ").slice(1).join(" · ") !== dto.memo.trim() ||
            !previous.lines.some(line => line.accountId === debitId && line.debit === dto.amount) ||
            !previous.lines.some(line => line.accountId === creditId && line.credit === dto.amount)) {
          throw new BadRequestException("Nomor permintaan sudah digunakan. Muat ulang riwayat.");
        }
        return previous;
      }
      if (!company || (company.closedThrough && dto.date <= company.closedThrough.toISOString().slice(0, 10))) {
        throw new BadRequestException("Periode akuntansi sudah ditutup");
      }
      const accounts = await tx.account.findMany({ where: { companyId, id: { in: [debitId, creditId] } } });
      const cash = accounts.find(a => a.id === dto.cashAccountId);
      const other = accounts.find(a => a.id === dto.otherAccountId);
      if (!cash || !other || !isCashAccount(cash)) throw new BadRequestException("Pilih akun kas atau bank perusahaan");
      const allowed = dto.kind === "cash_transfer" ? isCashAccount(other) :
        incoming ? (other.type === "revenue" && other.code !== codes.revenue) ||
          (other.type === "equity" && other.code === codes.capital) :
          other.type === "expense" && ![codes.cogs, codes.purchases, codes.depreciationExpense].includes(other.code);
      if (!allowed) throw new BadRequestException("Akun tujuan tidak sesuai dengan jenis transaksi");
      const number = await nextDocumentNumber(tx, companyId, cashSeries[dto.kind], date);
      return tx.journalEntry.create({ data: {
        companyId, date, source: dto.kind, sourceId: dto.requestId, status: "posted",
        memo: number + " · " + dto.memo.trim(),
        lines: { create: [
          { accountId: debitId, debit: dto.amount, credit: 0 },
          { accountId: creditId, debit: 0, credit: dto.amount },
        ] },
      }, include });
    });
  }

  async createEntry(userId: string, companyId: string, dto: CreateJournalEntryDto) {
    await this.assertOwner(userId, companyId);
    await this.assertPeriodOpen(companyId, dto.date ?? new Date());
    const rawLines = dto.lines ?? [];
    if (rawLines.length === 0) {
      throw new BadRequestException("At least 1 journal line is required");
    }

    // If client doesn't specify status, infer it:
    // - 1 line can never be balanced => draft
    // - otherwise posted if balanced else draft
    const normalizedForInference = rawLines.length >= 2 ? this.normalizeLines(rawLines) : null;
    const inferredStatus =
      rawLines.length < 2
        ? "draft"
        : normalizedForInference!.totalDebit === normalizedForInference!.totalCredit
          ? "posted"
          : "draft";
    const status = dto.status ?? inferredStatus;

    // For posted entries we require at least 2 lines and balance.
    if (status === "posted" && rawLines.length < 2) {
      throw new BadRequestException("At least 2 journal lines are required");
    }

    const { lines, totalDebit, totalCredit } =
      rawLines.length >= 2 ? this.normalizeLines(rawLines) : this.normalizeDraftLines(rawLines);

    const balanced = totalDebit === totalCredit;
    if (status === "posted" && !balanced) {
      throw new BadRequestException("Journal entry is not balanced");
    }

    await this.ensureAccounts(companyId, lines.map((l) => l.accountId));

    return this.prisma.$transaction(async (tx) => {
      const entry = await tx.journalEntry.create({
        data: {
          companyId,
          date: dto.date ?? new Date(),
          memo: dto.memo,
          status,
        },
      });
      await tx.journalLine.createMany({
        data: lines.map((line) => ({
          entryId: entry.id,
          accountId: line.accountId,
          debit: line.debit,
          credit: line.credit,
          memo: line.memo,
        })),
      });
      return tx.journalEntry.findFirst({
        where: { id: entry.id },
        include: {
          lines: {
            include: {
              account: { select: { id: true, code: true, name: true } },
            },
          },
        },
      });
    });
  }

  async updateEntry(userId: string, companyId: string, entryId: string, dto: UpdateJournalEntryDto) {
    await this.assertOwner(userId, companyId);
    const existing = await this.prisma.journalEntry.findFirst({
      where: { id: entryId, companyId },
    });
    if (!existing) {
      throw new NotFoundException("Journal entry not found");
    }
    if (existing.source) {
      throw new BadRequestException("Operational journal entries cannot be edited directly. Use reversal or adjustment journal.");
    }
    if (existing.status === "posted") {
      throw new BadRequestException("Posted journal entries cannot be edited directly. Use reversal or a new adjustment journal.");
    }
    await this.assertPeriodOpen(companyId, existing.date);
    await this.assertPeriodOpen(companyId, dto.date ?? existing.date);

    let normalizedLines: ReturnType<typeof this.normalizeLines> | null = null;
    if (dto.lines) {
      if (dto.lines.length === 0) {
        throw new BadRequestException("At least 1 journal line is required");
      }
      const wantsPosted = (dto.status ?? existing.status ?? "posted") === "posted";
      if (wantsPosted && dto.lines.length < 2) {
        throw new BadRequestException("At least 2 journal lines are required");
      }
      normalizedLines =
        dto.lines.length >= 2 ? this.normalizeLines(dto.lines) : this.normalizeDraftLines(dto.lines);
      await this.ensureAccounts(companyId, normalizedLines.lines.map((l) => l.accountId));
    }

    const nextStatus = dto.status ?? existing.status ?? "posted";
    if (nextStatus === "posted") {
      if (normalizedLines) {
        if (normalizedLines.totalDebit !== normalizedLines.totalCredit) {
          throw new BadRequestException("Journal entry is not balanced");
        }
      } else if (dto.status === "posted") {
        // Posting without changing lines: validate existing lines are balanced.
        const currentLines = await this.prisma.journalLine.findMany({
          where: { entryId },
          select: { accountId: true, debit: true, credit: true, memo: true },
        });
        const totals = this.normalizeLines(
          currentLines.map((l) => ({ ...l, memo: l.memo ?? undefined })),
        );
        if (totals.totalDebit !== totals.totalCredit) {
          throw new BadRequestException("Journal entry is not balanced");
        }
      }
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.journalEntry.update({
        where: { id: entryId },
        data: {
          date: dto.date ?? existing.date,
          memo: dto.memo ?? existing.memo,
          status: dto.status ?? existing.status,
        },
      });

      if (normalizedLines) {
        await tx.journalLine.deleteMany({ where: { entryId } });
        await tx.journalLine.createMany({
          data: normalizedLines.lines.map((line) => ({
            entryId,
            accountId: line.accountId,
            debit: line.debit,
            credit: line.credit,
            memo: line.memo,
          })),
        });
      }

      return tx.journalEntry.findFirst({
        where: { id: entryId },
        include: {
          lines: {
            include: {
              account: { select: { id: true, code: true, name: true } },
            },
          },
        },
      });
    });
  }

  async deleteEntry(userId: string, companyId: string, entryId: string) {
    await this.assertOwner(userId, companyId);
    const existing = await this.prisma.journalEntry.findFirst({
      where: { id: entryId, companyId },
    });
    if (!existing) {
      throw new NotFoundException("Journal entry not found");
    }
    if (existing.source) {
      throw new BadRequestException("Operational journal entries cannot be deleted directly. Use reversal or adjustment journal.");
    }
    if (existing.status === "posted") {
      throw new BadRequestException("Posted journal entries cannot be deleted directly. Use reversal or a new adjustment journal.");
    }
    await this.assertPeriodOpen(companyId, existing.date);

    await this.prisma.journalEntry.delete({ where: { id: entryId } });
    return { success: true };
  }

  async reverseEntry(userId: string, companyId: string, entryId: string) {
    await this.assertOwner(userId, companyId);
    const existing = await this.prisma.journalEntry.findFirst({
      where: { id: entryId, companyId },
      include: {
        lines: true,
      },
    });
    if (!existing) {
      throw new NotFoundException("Journal entry not found");
    }
    if (existing.source && !Object.hasOwn(cashSeries, existing.source)) {
      throw new BadRequestException("Gunakan pembalikan di modul transaksi asal.");
    }
    if (existing.status !== "posted") {
      throw new BadRequestException("Only posted journal entries can be reversed.");
    }
    const duplicateReversal = await this.prisma.journalEntry.findFirst({
      where: {
        companyId,
        source: "journal_reversal",
        sourceId: existing.id,
      },
      select: { id: true },
    });
    if (duplicateReversal) {
      throw new BadRequestException("This journal entry has already been reversed.");
    }

    const reversalDate = new Date();
    await this.assertPeriodOpen(companyId, reversalDate);

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "JournalEntry" WHERE id = ${entryId} AND "companyId" = ${companyId} FOR UPDATE`;
      if (await tx.journalEntry.findFirst({ where: { companyId, source: "journal_reversal", sourceId: entryId } })) {
        throw new BadRequestException("Jurnal sudah dibalik");
      }
      if (existing.source && existing.date.toISOString().slice(0, 10) > reversalDate.toISOString().slice(0, 10)) {
        throw new BadRequestException("Tanggal pembalikan mendahului transaksi");
      }
      const reversal = await tx.journalEntry.create({
        data: {
          companyId,
          date: reversalDate,
          memo: existing.memo ? `Pembalikan · ${existing.memo}` : "Pembalikan jurnal penyesuaian",
          source: "journal_reversal",
          sourceId: existing.id,
          status: "posted",
        },
      });

      await tx.journalLine.createMany({
        data: existing.lines.map((line) => ({
          entryId: reversal.id,
          accountId: line.accountId,
          debit: line.credit,
          credit: line.debit,
          memo: line.memo ? `Pembalikan · ${line.memo}` : "Baris pembalikan",
        })),
      });

      return tx.journalEntry.findFirst({
        where: { id: reversal.id },
        include: {
          lines: {
            include: {
              account: { select: { id: true, code: true, name: true } },
            },
          },
        },
      });
    });
  }

  private async assertPeriodOpen(companyId: string, effectiveDate: Date) {
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { closedThrough: true },
    });
    if (!company?.closedThrough) return;

    const boundary = new Date(company.closedThrough);
    boundary.setUTCHours(23, 59, 59, 999);
    if (effectiveDate <= boundary) {
      throw new BadRequestException("This accounting period is closed. Record the correction in an open period using adjustment or reversal flow.");
    }
  }

  private normalizeLines(lines: JournalLineDto[]) {
    if (!lines?.length || lines.length < 2) {
      throw new BadRequestException("At least 2 journal lines are required");
    }
    let totalDebit = 0;
    let totalCredit = 0;
    const normalized = lines.map((line) => {
      const debit = Number(line.debit ?? 0);
      const credit = Number(line.credit ?? 0);
      if ((debit > 0 && credit > 0) || (debit === 0 && credit === 0)) {
        throw new BadRequestException("Each line must have either debit or credit");
      }
      totalDebit += debit;
      totalCredit += credit;
      return {
        accountId: line.accountId,
        debit,
        credit,
        memo: line.memo,
      };
    });
    return { lines: normalized, totalDebit, totalCredit };
  }

  private normalizeDraftLines(lines: JournalLineDto[]) {
    // Drafts are allowed to be unbalanced and can be entered progressively.
    // Still enforce: at least 1 line, must reference an account, and must have some amount.
    if (!lines?.length) {
      throw new BadRequestException("At least 1 journal line is required");
    }
    let totalDebit = 0;
    let totalCredit = 0;
    const normalized = lines.map((line) => {
      const debit = Number(line.debit ?? 0);
      const credit = Number(line.credit ?? 0);
      if (!line.accountId) {
        throw new BadRequestException("Each line must have an account");
      }
      if (debit === 0 && credit === 0) {
        throw new BadRequestException("Each line must have a debit or credit amount");
      }
      totalDebit += debit;
      totalCredit += credit;
      return {
        accountId: line.accountId,
        debit,
        credit,
        memo: line.memo,
      };
    });
    return { lines: normalized, totalDebit, totalCredit };
  }

  private async ensureAccounts(companyId: string, accountIds: string[]) {
    const uniqueIds = Array.from(new Set(accountIds));
    const count = await this.prisma.account.count({
      where: { companyId, id: { in: uniqueIds } },
    });
    if (count !== uniqueIds.length) {
      throw new BadRequestException("One or more accounts are invalid");
    }
  }

  private async assertMember(userId: string, companyId: string) {
    const membership = await this.prisma.companyMember.findUnique({
      where: { userId_companyId: { userId, companyId } },
    });
    if (!membership) {
      throw new ForbiddenException("Not a member of this company");
    }
    return membership;
  }

  private async assertOwner(userId: string, companyId: string) {
    const membership = await this.prisma.companyMember.findUnique({
      where: { userId_companyId: { userId, companyId } },
    });
    if (!membership || !["owner","accountant"].includes(membership.role)) {
      throw new ForbiddenException("Owner role required");
    }
    return membership;
  }
}
