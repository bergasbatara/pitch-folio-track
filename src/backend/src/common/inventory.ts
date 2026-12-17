import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { DEFAULT_ACCOUNTS, DEFAULT_ACCOUNT_CODES as codes } from "../accounts/accounts.defaults";

type Tx = Prisma.TransactionClient;

// The row lock keeps the quantity and its remaining carrying value in the same snapshot.
export async function changeInventory(tx: Tx, companyId: string, id: string, date: Date,
  quantityChange: number, fixedChange?: number) {
  const [product] = await tx.$queryRaw<Array<{
    stock: number; inventoryValue: Prisma.Decimal | null; inventoryAsOf: Date | null; type: string;
  }>>`SELECT "stock", "inventoryValue", "inventoryAsOf", "type" FROM "Product"
    WHERE "companyId" = ${companyId} AND "id" = ${id} FOR UPDATE`;
  if (!product) throw new BadRequestException("Produk tidak ditemukan");
  if (product.type === "jasa") return null;
  if (product.inventoryValue == null && product.stock !== 0) {
    throw new BadRequestException("Verifikasi nilai persediaan lama di menu Produk sebelum bertransaksi");
  }
  const day = date.toISOString().slice(0, 10);
  if (product.inventoryAsOf && day < product.inventoryAsOf.toISOString().slice(0, 10)) {
    throw new BadRequestException("Tanggal mendahului mutasi stok terakhir. Periksa urutan transaksi.");
  }
  const stock = product.stock + quantityChange;
  if (stock < 0) throw new BadRequestException("Stok tidak mencukupi");
  const value = new Prisma.Decimal(product.inventoryValue ?? 0);
  // Round the extended cost once, leaving any rounding remainder in stock.
  const change = fixedChange ?? value.mul(quantityChange).div(product.stock).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP).toNumber();
  const remaining = value.plus(change);
  if (!Number.isSafeInteger(change) || Math.abs(change) > 2147483647 || remaining.isNegative() || (!stock && !remaining.isZero())) {
    throw new BadRequestException("Nilai persediaan tidak sesuai dengan stok. Periksa biaya dan urutan retur.");
  }
  await tx.product.update({ where: { id }, data: { stock, inventoryValue: remaining, inventoryAsOf: date } });
  return Math.abs(change);
}

export async function postInventory(tx: Tx, companyId: string, sourceId: string, date: Date,
  amount: number, source: "opening_product" | "sale_cost", memo: string) {
  if (!amount) return;
  if (!Number.isInteger(amount) || amount < 0 || amount > 2147483647) throw new BadRequestException("Nilai stok tidak valid");
  const opening = source === "opening_product";
  const debit = opening ? codes.inventory : codes.cogs;
  const credit = opening ? codes.openingBalanceSuspense : codes.inventory;
  const defaults = DEFAULT_ACCOUNTS.filter(a => a.code === debit || a.code === credit);
  await tx.account.createMany({ data: defaults.map(account => ({ ...account, companyId })), skipDuplicates: true });
  const accounts = await tx.account.findMany({ where: { companyId, code: { in: [debit, credit] } } });
  const lines = defaults.map(mapping => {
    const account = accounts.find(a => a.code === mapping.code && a.type === mapping.type && a.isSystem);
    if (!account) throw new BadRequestException("Periksa pemetaan akun " + mapping.code);
    return { accountId: account.id, debit: mapping.code === debit ? amount : 0, credit: mapping.code === credit ? amount : 0 };
  });
  await tx.journalEntry.create({ data: { companyId, date, source, sourceId, memo, status: "posted", lines: { create: lines } } });
}
