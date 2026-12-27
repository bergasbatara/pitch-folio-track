export type Payment = {
  id: string;
  source: string;
  bill: string;
  date: string;
  amount: number;
  account: string;
};
type Bill = {
  id: string;
  amount: number;
  paidAmount: number;
  status: string;
  dueDate: string;
  description: string;
  createdAt: string;
};
type Trade = {
  billingNumber?: string;
  billingItem?: string;
  id: string;
  status: string;
  documentNumber?: string;
  settlementType: string;
  quantity: number;
  taxAmount: number;
  transactionType: string;
  dueDate?: string;
};
export type Documents = {
  sales: (Trade & {
    soldAt: string;
    product: { name: string };
    customerName?: string;
    customerId?: string;
    originSaleId?: string;
    totalPrice: number;
    pricePerUnit: number;
  })[];
  purchases: (Trade & {
    date: string;
    itemName: string;
    supplier?: string;
    supplierId?: string;
    originPurchaseId?: string;
    totalCost: number;
    unitCost: number;
  })[];
  receivables: (Bill & { saleId?: string; customerName: string })[];
  payables: (Bill & { purchaseId?: string; supplierName: string })[];
  payments: Payment[];
};
export const buckets = [
  "Belum jatuh tempo",
  "1–30 hari",
  "31–60 hari",
  "61–90 hari",
  "> 90 hari",
];
export function overdue(due: string, day: string) {
  return Math.max(
    0,
    (Date.parse(day.slice(0, 10)) - Date.parse(due.slice(0, 10))) / 86400000,
  );
}
export const bucket = (days: number) =>
  days === 0 ? 0 : days <= 30 ? 1 : days <= 60 ? 2 : days <= 90 ? 3 : 4;
export function invoices(data: Documents, selling: boolean, day: string) {
  const bills = selling
    ? data.receivables.map((b) => ({
        ...b,
        party: b.customerName,
        link: b.saleId,
      }))
    : data.payables.map((b) => ({
        ...b,
        party: b.supplierName,
        link: b.purchaseId,
      }));
  const trades = selling
    ? data.sales.map((t) => ({
        ...t,
        date: t.soldAt,
        item: t.billingItem || t.product.name,
        party: t.customerName,
        partyId: t.customerId,
        origin: t.originSaleId,
        total: t.totalPrice,
        price: t.pricePerUnit,
      }))
    : data.purchases.map((t) => ({
        ...t,
        item: t.itemName,
        party: t.supplier,
        partyId: t.supplierId,
        origin: t.originPurchaseId,
        total: t.totalCost,
        price: t.unitCost,
      }));
  const byTrade = new Map(bills.map((b) => [b.link, b] as const));
  const corrections = new Map(
    trades
      .filter((t) => t.origin)
      .map((t) => [t.origin, t.transactionType] as const),
  );
  const collected = new Map<string, Payment[]>();
  for (const p of data.payments)
    if (p.source === (selling ? "receivable_payment" : "payable_payment")) {
      const list = collected.get(p.bill) ?? [];
      list.push(p);
      collected.set(p.bill, list);
    }
  function row(
    t: (typeof trades)[number] | undefined,
    b: (typeof bills)[number] | undefined,
  ) {
    const correction = t && corrections.get(t.id);
    const voided =
      b?.status === "voided" || t?.status === "voided" || !!correction;
    const total = t?.total ?? b!.amount;
    const paid = voided
      ? 0
      : (b?.paidAmount ?? (t?.settlementType === "cash" ? total : 0));
    const remaining = voided ? 0 : total - paid;
    const due = (b?.dueDate ?? t?.dueDate ?? "").slice(0, 10);
    const days = remaining > 0 && due ? overdue(due, day) : 0;
    const payments = b ? (collected.get(b.id) ?? []) : [];
    const party = t?.party || b?.party || "Umum";
    const mismatch =
      !voided &&
      ((!!b &&
        (b.amount !== total ||
          payments.reduce((sum, p) => sum + p.amount, 0) !== paid)) ||
        (!b && t?.settlementType !== "cash"));
    return {
      group: t?.billingNumber,
      eligible: !!t?.partyId && !voided && !mismatch && !t.billingNumber,
      id: t?.id ?? b!.id,
      number: t?.documentNumber || b?.description || "Tanpa nomor",
      party,
      key: t?.partyId || "name:" + party,
      date: (t?.date ?? b!.createdAt).slice(0, 10),
      item: t?.item ?? b!.description,
      quantity: t?.quantity ?? 1,
      price: t?.price ?? total,
      tax: t?.taxAmount ?? 0,
      total,
      paid,
      remaining,
      due,
      days,
      voided,
      mismatch,
      payments,
      cash: t?.settlementType === "cash",
      status: voided
        ? correction?.endsWith("_return")
          ? "Diretur"
          : "Dibatalkan"
        : !remaining
          ? "Lunas"
          : days
            ? "Terlambat " + days + " hari"
            : paid
              ? "Sebagian"
              : "Belum dibayar",
    };
  }
  return [
    ...trades
      .filter(
        (t) => !t.origin && ["sale", "purchase"].includes(t.transactionType),
      )
      .map((t) => row(t, byTrade.get(t.id))),
    ...bills.filter((b) => !b.link).map((b) => row(undefined, b)),
  ].sort((a, b) => b.date.localeCompare(a.date));
}
export type Invoice = ReturnType<typeof invoices>[number];
