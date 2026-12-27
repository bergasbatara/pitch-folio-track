export type Period = {
  month: string;
  active: boolean;
  revenue: number;
  expense: number;
  profit: number;
  cash: number;
};
export const shift = (month: string, n: number) => {
  const d = new Date(month + "-01T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};
export const margin = (p: Period) =>
  p.revenue > 0 ? (p.profit * 100) / p.revenue : null;
export function project(
  rows: Period[],
  sales: number,
  cost: number,
  months: number,
) {
  if (
    rows.length !== 3 ||
    !rows.every((p) => p.active) ||
    ![sales, cost].every((n) => Number.isFinite(n) && n >= -100 && n <= 100) ||
    ![3, 6, 12].includes(months)
  )
    return [];
  const mean = (key: "revenue" | "expense") =>
    rows.reduce((sum, p) => sum + p[key], 0) / 3;
  return Array.from({ length: months }, (_, i) => {
    const revenue = Math.round(mean("revenue") * (1 + sales / 100) ** (i + 1));
    const expense = Math.round(mean("expense") * (1 + cost / 100) ** (i + 1));
    return {
      month: shift(rows[2].month, i + 1),
      revenue,
      expense,
      profit: revenue - expense,
    };
  });
}
