import { expect, it } from "vitest";
import { bucket, invoices, overdue, type Documents } from "./invoiceData";
import {
  parseCsv,
  readSheet,
  normalize,
  candidates,
  template,
} from "./bankStatement";
import { xlsx } from "@/features/financial-statements/lib/tableExport";

it("uses calendar days, including due today, on every aging boundary", () => {
  expect(overdue("2026-12-01T23:59:59.999Z", "2026-12-02")).toBe(1);
  expect(overdue("2026-12-03", "2026-12-02")).toBe(0);
  expect([0, 1, 30, 31, 60, 61, 90, 91].map(bucket)).toEqual([
    0, 1, 1, 2, 2, 3, 3, 4,
  ]);
});
it("reports only outstanding balances, preserves payment details and excludes returns", () => {
  const sale = {
    id: "a",
    customerName: "Ayu",
    soldAt: "2026-01-01",
    product: { name: "Teh" },
    totalPrice: 100,
    quantity: 2,
    pricePerUnit: 50,
    transactionType: "sale",
    settlementType: "receivable",
    taxAmount: 0,
    status: "posted",
  };
  const docs: Documents = {
    sales: [sale],
    purchases: [],
    payables: [],
    receivables: [
      {
        saleId: "a",
        id: "b",
        customerName: "Ayu",
        createdAt: sale.soldAt,
        description: "Teh",
        amount: 100,
        paidAmount: 25,
        status: "partial",
        dueDate: "2026-01-02",
      },
    ],
    payments: [
      {
        id: "j",
        source: "receivable_payment",
        bill: "b",
        account: "Bank",
        amount: 25,
        date: "2026-01-02",
      },
    ],
  };
  expect(invoices(docs, true, "2026-01-05")[0]).toMatchObject({
    remaining: 75,
    days: 3,
    mismatch: false,
    paid: 25,
  });
  docs.payments = [];
  expect(invoices(docs, true, "2026-01-05")[0].mismatch).toBe(true);
  docs.sales.push({
    ...sale,
    id: "c",
    originSaleId: "a",
    transactionType: "sale_return",
  });
  const rows = invoices(docs, true, "2026-01-05");
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ remaining: 0, days: 0, voided: true });
});
it("reads quoted CSV and XLSX, rejects duplicates, bad dates and fractional rupiah", () => {
  const rows = parseCsv(template.replace("Penerimaan", '"Nama, toko"'));
  expect(normalize(rows)[0].description).toBe("Nama, toko");
  expect(normalize(readSheet(xlsx(rows)))).toEqual(normalize(rows));
  expect(() => normalize([...rows, rows[1]])).toThrow(/ganda/);
  for (const v of ["-2.5", "10,000", "0"])
    expect(() => normalize([rows[0], ["2026-01-01", "a", "b", v]])).toThrow();
  expect(() =>
    normalize(parseCsv(template.replace("01-15", "02-31"))),
  ).toThrow();
});
it("requires exact signed amounts and dates within seven days and does not silently select a duplicate", () => {
  const row = normalize(parseCsv(template))[1];
  const line = {
    lineId: "l",
    amount: -2500,
    date: "2026-01-23",
    memo: "Biaya",
  };
  expect(
    candidates(row, [
      line,
      { ...line, amount: 2500 },
      { ...line, date: "2026-01-24" },
      { ...line, lineId: "j", date: row.date },
    ]).map((l) => l.lineId),
  ).toEqual(["j", "l"]);
});
