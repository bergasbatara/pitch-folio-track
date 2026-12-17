import { BadRequestException, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";

export async function nextDocumentNumber(tx: Prisma.TransactionClient, companyId: string, series: string, date: Date) {
  const prefix = series + "-" + date.toISOString().slice(0, 7).replace("-", "");
  const counter = await tx.documentCounter.upsert({
    where: { companyId_prefix: { companyId, prefix } },
    create: { companyId, prefix, value: 1 },
    update: { value: { increment: 1 } },
  });
  return prefix + "-" + String(counter.value).padStart(4, "0");
}

export async function resolveContact(tx: Prisma.TransactionClient, companyId: string, kind: "customer" | "supplier",
  id: string | null | undefined, required: boolean) {
  if (!id) {
    if (required) throw new BadRequestException(kind === "customer" ? "Pilih pelanggan untuk penjualan kredit" : "Pilih pemasok untuk pembelian kredit");
    return null;
  }
  const query = { where: { companyId, id }, select: { id: true, name: true } };
  const contact = kind === "customer" ? await tx.customer.findFirst(query) : await tx.supplier.findFirst(query);
  if (!contact) throw new NotFoundException("Kontak tidak ditemukan");
  return contact;
}

export function paymentDeadline(method: string, date: Date, due?: string | Date | null) {
  if (method === "cash") return null;
  const day = date.toISOString().slice(0, 10);
  const target = due instanceof Date ? due.toISOString().slice(0, 10) : due ?? day;
  const result = new Date(target + "T23:59:59.999Z");
  if (!Number.isFinite(result.getTime()) || result.toISOString().slice(0, 10) !== target || target < day) {
    throw new BadRequestException("Tanggal jatuh tempo tidak boleh sebelum tanggal transaksi");
  }
  return result;
}

// A single conditional write prevents simultaneous orders from overselling.
export async function moveStock(tx: Prisma.TransactionClient, companyId: string,
  product: { id: string; type: string }, delta: number) {
  if (product.type === "jasa" || !delta) return;
  const result = await tx.product.updateMany({
    where: { companyId, id: product.id, ...(delta < 0 ? { stock: { gte: -delta } } : {}) },
    data: { stock: { increment: delta } },
  });
  if (result.count !== 1) throw new BadRequestException("Stok tidak mencukupi");
}
