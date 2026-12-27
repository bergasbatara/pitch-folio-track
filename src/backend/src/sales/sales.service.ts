import { changeInventory, postInventory } from "../common/inventory";
import { nextDocumentNumber, paymentDeadline, resolveContact } from "../common/trade-document";
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { CreateSaleDto } from "./dto/create-sale.dto";
import { UpdateSaleDto } from "./dto/update-sale.dto";
import type { Prisma } from "@prisma/client";
import { DEFAULT_ACCOUNTS, DEFAULT_ACCOUNT_CODES } from "../accounts/accounts.defaults";

@Injectable()
export class SalesService {
  constructor(private readonly prisma: PrismaService) {}

  async listSales(userId: string, companyId: string) {
    await this.assertMember(userId, companyId);
    const sales = await this.prisma.sale.findMany({
      where: { companyId },
      include: {
        product: { select: { type: true, name: true } },
        taxCode: { select: { name: true } },
      },
      orderBy: { soldAt: "desc" },
    });
    return sales.map((sale) => ({
      ...sale,
      productName: sale.product.name,
      taxCodeName: sale.taxCode?.name ?? null,
    }));
  }

  async getSale(userId: string, companyId: string, saleId: string) {
    await this.assertMember(userId, companyId);
    const sale = await this.prisma.sale.findFirst({
      where: { id: saleId, companyId },
      include: {
        product: { select: { type: true, name: true } },
        taxCode: { select: { name: true } },
      },
    });
    if (!sale) {
      throw new NotFoundException("Sale not found");
    }
    return { ...sale, productName: sale.product.name, taxCodeName: sale.taxCode?.name ?? null };
  }

  async createSale(userId: string, companyId: string, dto: CreateSaleDto) {
    await this.assertMember(userId, companyId);
    return this.prisma.$transaction(async (tx) => {
      const effectiveDate = dto.soldAt ?? new Date();
      await this.assertPeriodOpen(tx, companyId, effectiveDate);
      if (!dto.productId && !dto.productCode) {
        throw new BadRequestException("Product is required");
      }
      const product = await tx.product.findFirst({
        where: dto.productId
          ? { id: dto.productId, companyId }
          : { code: dto.productCode, companyId },
      });
      if (!product) {
        throw new NotFoundException("Product not found");
      }
      if (product.type !== "jasa" && product.stock < dto.quantity) {
        throw new BadRequestException("Insufficient stock");
      }
      const taxCode = await this.resolveTaxCode(tx, companyId, dto.taxCodeId);
      const subtotalAmount = dto.quantity * dto.pricePerUnit;
      const taxRate = taxCode?.rate ?? 0;
      const taxAmount = this.calculateTaxAmount(subtotalAmount, taxRate);
      const totalPrice = subtotalAmount + taxAmount;
      const settlementType = dto.settlementType ?? "receivable";
      const contact = await resolveContact(tx, companyId, "customer", dto.customerId, settlementType !== "cash");
      const dueDate = paymentDeadline(settlementType, effectiveDate, dto.dueDate);
      const documentNumber = await nextDocumentNumber(tx, companyId, "INV", effectiveDate);
      const costOfGoods = await changeInventory(tx, companyId, product.id, effectiveDate, -dto.quantity, undefined, documentNumber, userId);
      const sale = await tx.sale.create({
        data: {
          companyId,
          productId: product.id,
          taxCodeId: taxCode?.id,
          status: "posted",
          settlementType,
          documentNumber, dueDate, costOfGoods,
          customerId: contact?.id,
          customerName: contact?.name,
          quantity: dto.quantity,
          pricePerUnit: dto.pricePerUnit,
          subtotalAmount,
          taxRate,
          taxAmount,
          totalPrice,
          soldAt: effectiveDate,
        },
        include: {
          product: { select: { type: true, name: true } },
          taxCode: { select: { name: true } },
        },
      });

      await this.syncSaleSettlement(tx, companyId, sale, product.name, /^(PPN|VAT)/i.test(taxCode?.code??"") ? DEFAULT_ACCOUNT_CODES.outputVat : DEFAULT_ACCOUNT_CODES.taxPayable);
      if (costOfGoods) await postInventory(tx, companyId, sale.id, effectiveDate, costOfGoods, "sale_cost", "HPP " + documentNumber);
      return { ...sale, productName: product.name, taxCodeName: sale.taxCode?.name ?? null };
    });
  }

  async updateSale(userId: string, companyId: string, saleId: string, dto: UpdateSaleDto) {
    await this.assertMember(userId, companyId);
    return this.prisma.$transaction(async (tx) => {
      const sale = await tx.sale.findFirst({
        where: { id: saleId, companyId },
      });
      if (!sale) {
        throw new NotFoundException("Sale not found");
      }
      this.assertTransactionMutable(sale.status, "Sale");
      await this.assertPeriodOpen(tx, companyId, sale.soldAt);
      await this.assertPeriodOpen(tx, companyId, dto.soldAt ?? sale.soldAt);

      const resolvedProductId = dto.productCode
        ? (await tx.product.findFirst({
            where: { companyId, code: dto.productCode },
            select: { id: true },
          }))?.id
        : dto.productId;
      if (dto.productCode && !resolvedProductId) {
        throw new NotFoundException("Product not found");
      }
      const targetProductId = resolvedProductId ?? sale.productId;
      const quantity = dto.quantity ?? sale.quantity;
      const pricePerUnit = dto.pricePerUnit ?? sale.pricePerUnit;
      const nextTaxCodeId = dto.taxCodeId === undefined ? sale.taxCodeId : dto.taxCodeId;
      const taxCode = await this.resolveTaxCode(tx, companyId, nextTaxCodeId);
      const subtotalAmount = quantity * pricePerUnit;
      const taxRate = taxCode?.rate ?? 0;
      const taxAmount = this.calculateTaxAmount(subtotalAmount, taxRate);
      const settlementType = dto.settlementType ?? sale.settlementType;
      const contactId = dto.customerId === undefined ? sale.customerId : dto.customerId;
      const contact = await resolveContact(tx, companyId, "customer", contactId, settlementType !== "cash");
      const dueDate = paymentDeadline(settlementType, dto.soldAt ?? sale.soldAt, dto.dueDate ?? sale.dueDate);

      if (targetProductId !== sale.productId && !await tx.product.findFirst({ where: { companyId, id: targetProductId } })) {
        throw new NotFoundException("Product not found");
      }
      const updated = await tx.sale.update({
        where: { id: sale.id },
        data: {
          productId: targetProductId,
          taxCodeId: taxCode?.id ?? null,
          settlementType,
          dueDate,
          customerId: contact?.id ?? null,
          customerName: contactId === sale.customerId ? sale.customerName : contact?.name ?? null,
          quantity,
          pricePerUnit,
          subtotalAmount,
          taxRate,
          taxAmount,
          totalPrice: subtotalAmount + taxAmount,
          soldAt: dto.soldAt ?? sale.soldAt,
        },
        include: {
          product: { select: { type: true, name: true } },
          taxCode: { select: { name: true } },
        },
      });



      return {
        ...updated,
        productName: updated.product.name,
        taxCodeName: updated.taxCode?.name ?? null,
      };
    });
  }

  async deleteSale(userId: string, companyId: string, saleId: string) {
    await this.assertMember(userId, companyId);
    return this.prisma.$transaction(async (tx) => {
      const sale = await tx.sale.findFirst({
        where: { id: saleId, companyId },
      });
      if (!sale) {
        throw new NotFoundException("Sale not found");
      }
      this.assertTransactionMutable(sale.status, "Sale");
      await this.assertPeriodOpen(tx, companyId, sale.soldAt);
      const receivable = await tx.receivable.findFirst({
        where: { companyId, saleId: sale.id },
      });
      if (receivable) {
        if (receivable.paidAmount > 0) {
          throw new BadRequestException("Cannot delete a sale with recorded receivable payments");
        }
        await this.deleteReceivableForSale(tx, companyId, receivable.id);
      }
      await tx.journalEntry.deleteMany({
        where: { companyId, source: "sale", sourceId: sale.id },
      });
      await tx.sale.delete({ where: { id: sale.id } });
      return { success: true };
    });
  }

  async createSaleReturn(userId: string, companyId: string, saleId: string) {
    return this.createSaleCorrection(userId, companyId, saleId, "sale_return");
  }

  async createSaleCancellation(userId: string, companyId: string, saleId: string) {
    return this.createSaleCorrection(userId, companyId, saleId, "sale_cancellation");
  }

  private async createSaleCorrection(
    userId: string,
    companyId: string,
    saleId: string,
    transactionType: "sale_return" | "sale_cancellation",
  ) {
    await this.assertMember(userId, companyId);
    return this.prisma.$transaction(async (tx) => {
      const sale = await tx.sale.findFirst({
        where: { id: saleId, companyId },
        include: {
          product: { select: { type: true, name: true } },
          taxCode: { select: { name: true } },
        },
      });
      if (!sale) {
        throw new NotFoundException("Sale not found");
      }
      if (sale.transactionType !== "sale") {
        throw new BadRequestException("Only original posted sales can create return or cancellation entries");
      }
      if (sale.status !== "posted") {
        throw new BadRequestException("Only posted sales can create return or cancellation entries");
      }
      await tx.$queryRaw`SELECT id FROM "Sale" WHERE id = ${sale.id} AND "companyId" = ${companyId} FOR UPDATE`;
      await this.assertNoExistingSaleCorrection(tx, companyId, sale.id);

      const correctionDate = new Date();
      await this.assertPeriodOpen(tx, companyId, correctionDate);

      const receivable = await tx.receivable.findFirst({
        where: { companyId, saleId: sale.id },
      });
      if (receivable && receivable.paidAmount > 0) {
        throw new BadRequestException("Cannot create a return/cancellation for a receivable sale with recorded payments");
      }

      if (sale.costOfGoods != null) {
        await changeInventory(tx, companyId, sale.productId, correctionDate, sale.quantity, sale.costOfGoods, "Koreksi " + (sale.documentNumber ?? "penjualan"), userId);
      } else if (sale.product.type !== "jasa") {
        throw new BadRequestException("Verifikasi HPP transaksi lama sebelum retur");
      }

      const correction = await tx.sale.create({
        data: {
          companyId,
          productId: sale.productId,
          taxCodeId: sale.taxCodeId,
          status: "posted",
          transactionType,
          costOfGoods: sale.costOfGoods,
          originSaleId: sale.id,
          settlementType: sale.settlementType,
          quantity: sale.quantity,
          pricePerUnit: sale.pricePerUnit,
          subtotalAmount: sale.subtotalAmount,
          taxRate: sale.taxRate,
          taxAmount: sale.taxAmount,
          totalPrice: sale.totalPrice,
          soldAt: correctionDate,
          documentNumber: await nextDocumentNumber(tx, companyId, "INV-K", correctionDate),
          customerId: sale.customerId,
          customerName: sale.customerName,
        },
        include: {
          product: { select: { type: true, name: true } },
          taxCode: { select: { name: true } },
        },
      });

      const memoPrefix = transactionType === "sale_return"
        ? `Retur Penjualan ${sale.documentNumber ?? "lama"}`
        : `Pembatalan Penjualan ${sale.documentNumber ?? "lama"}`;

      if (sale.costOfGoods) {
        await this.createReversalEntries(tx, companyId, { source: "sale_cost", sourceId: sale.id },
          "HPP " + memoPrefix, "sale_cost_reversal", correction.id, correctionDate);
      }
      if (sale.settlementType === "cash") {
        await this.createReversalEntries(
          tx,
          companyId,
          { source: "sale", sourceId: sale.id },
          memoPrefix,
          transactionType,
          correction.id,
          correctionDate,
        );
      } else {
        if (!receivable) {
          throw new BadRequestException("Linked receivable not found for this sale");
        }
        await this.createReversalEntries(
          tx,
          companyId,
          { source: "receivable", sourceId: receivable.id },
          memoPrefix,
          transactionType === "sale_return" ? "receivable_return" : "receivable_cancellation",
          correction.id,
          correctionDate,
        );
        await tx.receivable.update({
          where: { id: receivable.id, paidAmount: 0 },
          data: { status: "voided" },
        });
      }

      return {
        ...correction,
        productName: correction.product.name,
        taxCodeName: correction.taxCode?.name ?? null,
      };
    });
  }

  private async assertMember(userId: string, companyId: string) {
    const membership = await this.prisma.companyMember.findUnique({
      where: { userId_companyId: { userId, companyId } },
    });
    if (!membership) {
      throw new ForbiddenException("Not a member of this company");
    }
  }

  private async ensureDefaultAccounts(tx: Prisma.TransactionClient, companyId: string) {
    const existing = await tx.account.findMany({
      where: { companyId },
      select: { code: true },
    });
    const existingCodes = new Set(existing.map((a) => a.code));
    const toCreate = DEFAULT_ACCOUNTS.filter((acc) => !existingCodes.has(acc.code)).map((acc) => ({
      ...acc,
      companyId,
    }));
    if (toCreate.length === 0) return;
    await tx.account.createMany({ data: toCreate, skipDuplicates: true });
  }

  private async getAccountIdByCode(tx: Prisma.TransactionClient, companyId: string, code: string) {
    const account = await tx.account.findFirst({ where: { companyId, code } });
    if (!account) {
      throw new NotFoundException(`Account ${code} not found`);
    }
    return account.id;
  }

  private async resolveTaxCode(tx: Prisma.TransactionClient, companyId: string, taxCodeId?: string | null) {
    if (!taxCodeId) return null;
    const taxCode = await tx.taxCode.findFirst({
      where: { id: taxCodeId, companyId },
    });
    if (!taxCode) {
      throw new NotFoundException("Tax code not found");
    }
    if(/^PPH/i.test(taxCode.code))throw new BadRequestException("Gunakan register bukti potong untuk PPh");
    return taxCode;
  }

  private calculateTaxAmount(baseAmount: number, taxRate: number) {
    return Math.round(baseAmount * (taxRate / 100));
  }

  private async assertNoExistingSaleCorrection(
    tx: Prisma.TransactionClient,
    companyId: string,
    saleId: string,
  ) {
    const existing = await tx.sale.findFirst({
      where: {
        companyId,
        originSaleId: saleId,
        status: "posted",
      },
      select: { id: true, transactionType: true },
    });
    if (existing) {
      throw new BadRequestException("A return or cancellation has already been recorded for this sale");
    }
  }

  private assertTransactionMutable(status: string, entityName: string) {
    if (status !== "draft") {
      throw new BadRequestException(`${entityName} is finalized and cannot be edited or deleted directly. Use reversal or adjustment journal.`);
    }
  }

  private async assertPeriodOpen(tx: Prisma.TransactionClient, companyId: string, effectiveDate: Date) {
    const company = await tx.company.findUnique({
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

  private async createReversalEntries(
    tx: Prisma.TransactionClient,
    companyId: string,
    filter: { source: string; sourceId: string },
    memoPrefix: string,
    reversalSource: string,
    reversalSourceId: string,
    date: Date,
  ) {
    const originals = await tx.journalEntry.findMany({
      where: { companyId, ...filter },
      include: { lines: true },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    });

    for (const original of originals) {
      const reversal = await tx.journalEntry.create({
        data: {
          companyId,
          date,
          memo: memoPrefix,
          source: reversalSource,
          sourceId: reversalSourceId,
          status: "posted",
        },
      });

      await tx.journalLine.createMany({
        data: original.lines.map((line) => ({
          entryId: reversal.id,
          accountId: line.accountId,
          debit: line.credit,
          credit: line.debit,
          memo: line.memo ?? undefined,
        })),
      });
    }
  }

  private async upsertSaleJournal(
    tx: Prisma.TransactionClient,
    companyId: string,
    saleId: string,
    subtotalAmount: number,
    taxAmount: number,
    totalPrice: number,
    soldAt: Date,
    documentNumber: string | null,
    liabilityCode: string,
  ) {
    await this.ensureDefaultAccounts(tx, companyId);
    const cashId = await this.getAccountIdByCode(tx, companyId, DEFAULT_ACCOUNT_CODES.cash);
    const revenueId = await this.getAccountIdByCode(tx, companyId, DEFAULT_ACCOUNT_CODES.revenue);
    const taxPayableId = await this.getAccountIdByCode(tx, companyId, liabilityCode);

    const existing = await tx.journalEntry.findFirst({
      where: { companyId, source: "sale", sourceId: saleId },
    });

    if (!existing) {
      const entry = await tx.journalEntry.create({
        data: {
          companyId,
          date: soldAt,
          memo: `Penjualan ${documentNumber ?? "lama"}`,
          source: "sale",
          sourceId: saleId,
          status: "posted",
        },
      });
      await tx.journalLine.createMany({ data: this.buildCashSaleJournalLines(entry.id, cashId, revenueId, taxPayableId, subtotalAmount, taxAmount, totalPrice) });
      return;
    }

    await tx.journalEntry.update({
      where: { id: existing.id },
      data: { date: soldAt, memo: `Penjualan ${documentNumber ?? "lama"}`, status: "posted" },
    });
    await tx.journalLine.deleteMany({ where: { entryId: existing.id } });
    await tx.journalLine.createMany({ data: this.buildCashSaleJournalLines(existing.id, cashId, revenueId, taxPayableId, subtotalAmount, taxAmount, totalPrice) });
  }

  private async syncSaleSettlement(
    tx: Prisma.TransactionClient,
    companyId: string,
    sale: {
      documentNumber: string | null; dueDate: Date | null; customerName: string | null;
      id: string;
      subtotalAmount: number;
      taxAmount: number;
      totalPrice: number;
      soldAt: Date;
      settlementType: string;
    },
    productName: string,
    liabilityCode:string,
  ) {
    const linkedReceivable = await tx.receivable.findFirst({
      where: { companyId, saleId: sale.id },
    });

    if (sale.settlementType === "cash") {
      if (linkedReceivable) {
        if (linkedReceivable.paidAmount > 0) {
          throw new BadRequestException("Cannot convert a settled receivable sale to cash");
        }
        await this.deleteReceivableForSale(tx, companyId, linkedReceivable.id);
      }
      await this.upsertSaleJournal(
        tx,
        companyId,
        sale.id,
        sale.subtotalAmount,
        sale.taxAmount,
        sale.totalPrice,
        sale.soldAt,
        sale.documentNumber,liabilityCode,
      );
      return;
    }

    await tx.journalEntry.deleteMany({
      where: { companyId, source: "sale", sourceId: sale.id },
    });
    await this.upsertReceivableForSale(tx, companyId, sale, productName,liabilityCode, linkedReceivable ?? undefined);
  }

  private async deleteReceivableForSale(
    tx: Prisma.TransactionClient,
    companyId: string,
    receivableId: string,
  ) {
    await tx.journalEntry.deleteMany({
      where: {
        companyId,
        OR: [
          { source: "receivable", sourceId: receivableId },
          { source: "receivable_payment", sourceId: receivableId },
        ],
      },
    });
    await tx.receivable.delete({ where: { id: receivableId } });
  }

  private async upsertReceivableForSale(
    tx: Prisma.TransactionClient,
    companyId: string,
    sale: { documentNumber: string | null; dueDate: Date | null; customerName: string | null; id: string; subtotalAmount: number; taxAmount: number; totalPrice: number; soldAt: Date },
    productName: string,
    liabilityCode:string,
    existing?: {
      id: string;
      paidAmount: number;
    },
  ) {
    await this.ensureDefaultAccounts(tx, companyId);
    const receivableAccountId = await this.getAccountIdByCode(tx, companyId, DEFAULT_ACCOUNT_CODES.receivable);
    const revenueId = await this.getAccountIdByCode(tx, companyId, DEFAULT_ACCOUNT_CODES.revenue);
    const taxPayableId = await this.getAccountIdByCode(tx, companyId, liabilityCode);
    const cashId = await this.getAccountIdByCode(tx, companyId, DEFAULT_ACCOUNT_CODES.cash);
    const paidAmount = Math.min(existing?.paidAmount ?? 0, sale.totalPrice);
    const dueDate = sale.dueDate ?? sale.soldAt;
    const description = ["Penjualan", sale.documentNumber, productName].filter(Boolean).join(" ");

    const receivable = existing
      ? await tx.receivable.update({
          where: { id: existing.id },
          data: {
            customerName: sale.customerName ?? "Pelanggan Umum",
            description,
            amount: sale.totalPrice,
            paidAmount,
            dueDate,
            status: this.getSettlementStatus(paidAmount, sale.totalPrice, dueDate),
          },
        })
      : await tx.receivable.create({
          data: {
            companyId,
            saleId: sale.id,
            customerName: sale.customerName ?? "Pelanggan Umum",
            description,
            amount: sale.totalPrice,
            paidAmount: 0,
            dueDate,
            status: this.getSettlementStatus(0, sale.totalPrice, dueDate),
          },
        });

    const receivableEntry = await tx.journalEntry.findFirst({
      where: { companyId, source: "receivable", sourceId: receivable.id },
    });

    const receivableJournalId = receivableEntry
      ? receivableEntry.id
      : (
          await tx.journalEntry.create({
            data: {
              companyId,
              date: sale.soldAt,
              memo: description,
              source: "receivable",
              sourceId: receivable.id,
              status: "posted",
            },
          })
        ).id;

    if (receivableEntry) {
      await tx.journalEntry.update({
        where: { id: receivableEntry.id },
        data: {
          date: sale.soldAt,
          memo: description,
          status: "posted",
        },
      });
      await tx.journalLine.deleteMany({ where: { entryId: receivableEntry.id } });
    }

    await tx.journalLine.createMany({
      data: this.buildReceivableSaleJournalLines(
        receivableJournalId,
        receivableAccountId,
        revenueId,
        taxPayableId,
        sale.subtotalAmount,
        sale.taxAmount,
        sale.totalPrice,
      ),
    });

    const paymentEntry = await tx.journalEntry.findFirst({
      where: { companyId, source: "receivable_payment", sourceId: receivable.id },
    });

    if (paidAmount <= 0) {
      if (paymentEntry) {
        await tx.journalEntry.delete({ where: { id: paymentEntry.id } });
      }
      return;
    }

    const paymentJournalId = paymentEntry
      ? paymentEntry.id
      : (
          await tx.journalEntry.create({
            data: {
              companyId,
              date: sale.soldAt,
              memo: `Pembayaran ${description}`,
              source: "receivable_payment",
              sourceId: receivable.id,
              status: "posted",
            },
          })
        ).id;

    if (paymentEntry) {
      await tx.journalEntry.update({
        where: { id: paymentEntry.id },
        data: {
          date: sale.soldAt,
          memo: `Pembayaran ${description}`,
          status: "posted",
        },
      });
      await tx.journalLine.deleteMany({ where: { entryId: paymentEntry.id } });
    }

    await tx.journalLine.createMany({
      data: [
        { entryId: paymentJournalId, accountId: cashId, debit: paidAmount, credit: 0 },
        { entryId: paymentJournalId, accountId: receivableAccountId, debit: 0, credit: paidAmount },
      ],
    });
  }

  private getSettlementStatus(paidAmount: number, amount: number, dueDate: Date) {
    if (paidAmount >= amount) return "paid";
    if (paidAmount > 0) return "partial";
    if (dueDate.getTime() < Date.now()) return "overdue";
    return "pending";
  }

  private buildCashSaleJournalLines(
    entryId: string,
    cashId: string,
    revenueId: string,
    taxPayableId: string,
    subtotalAmount: number,
    taxAmount: number,
    totalPrice: number,
  ) {
    return [
      { entryId, accountId: cashId, debit: totalPrice, credit: 0 },
      { entryId, accountId: revenueId, debit: 0, credit: subtotalAmount },
      ...(taxAmount > 0 ? [{ entryId, accountId: taxPayableId, debit: 0, credit: taxAmount }] : []),
    ];
  }

  private buildReceivableSaleJournalLines(
    entryId: string,
    receivableAccountId: string,
    revenueId: string,
    taxPayableId: string,
    subtotalAmount: number,
    taxAmount: number,
    totalPrice: number,
  ) {
    return [
      { entryId, accountId: receivableAccountId, debit: totalPrice, credit: 0 },
      { entryId, accountId: revenueId, debit: 0, credit: subtotalAmount },
      ...(taxAmount > 0 ? [{ entryId, accountId: taxPayableId, debit: 0, credit: taxAmount }] : []),
    ];
  }
}
