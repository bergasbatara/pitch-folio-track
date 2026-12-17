import { BadRequestException, ConflictException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { DEFAULT_ACCOUNT_CODES as codes } from "../accounts/accounts.defaults";

export async function settle(tx: Prisma.TransactionClient, kind: "receivable" | "payable",
  bill: { id: string; companyId: string; description: string; status: string; amount: number; paidAmount: number },
  paidAmount: number, date: Date, accountCode = codes.cash, expected?: number) {
  const { companyId, id } = bill;
  const delta = paidAmount - bill.paidAmount;
  if (bill.status === "voided" || delta <= 0 || paidAmount > bill.amount || (expected != null && expected !== bill.paidAmount)) {
    throw new BadRequestException("Periksa sisa tagihan dan jumlah pembayaran");
  }
  if (![codes.cash, codes.bank].includes(accountCode)) throw new BadRequestException("Pilih akun kas atau bank");
  const invoice = await tx.journalEntry.findFirst({ where: { companyId, source: kind, sourceId: id, status: "posted" } });
  if (!invoice || date.toISOString().slice(0, 10) < invoice.date.toISOString().slice(0, 10)) {
    throw new BadRequestException("Periksa jurnal dan tanggal transaksi asal");
  }
  const incoming = kind === "receivable";
  const control = incoming ? codes.receivable : codes.payable;
  const accounts = await tx.account.findMany({ where: { companyId, code: { in: [accountCode, control] } } });
  const cash = accounts.find(a => a.code === accountCode && a.type === "asset" && a.isSystem);
  const ledger = accounts.find(a => a.code === control && a.type === (incoming ? "asset" : "liability"));
  if (!cash || !ledger) throw new BadRequestException("Periksa pemetaan akun pembayaran");
  const where = { id, companyId, paidAmount: bill.paidAmount, amount: bill.amount, status: bill.status };
  const data = { paidAmount, status: paidAmount === bill.amount ? "paid" : "partial" };
  const result = incoming ? await tx.receivable.updateMany({ where, data }) : await tx.payable.updateMany({ where, data });
  if (result.count !== 1) throw new ConflictException("Tagihan berubah. Muat ulang sebelum membayar.");
  await tx.journalEntry.create({ data: {
    companyId, date, source: kind + "_payment", sourceId: id, status: "posted",
    memo: "Pembayaran " + bill.description,
    lines: { create: [
      { accountId: incoming ? cash.id : ledger.id, debit: delta, credit: 0 },
      { accountId: incoming ? ledger.id : cash.id, debit: 0, credit: delta },
    ] },
  } });
  return incoming ? tx.receivable.findUniqueOrThrow({ where: { id } }) : tx.payable.findUniqueOrThrow({ where: { id } });
}
