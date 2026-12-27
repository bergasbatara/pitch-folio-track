export const labels: Record<string, string> = {
  owner: "Pemilik",
  accountant: "Akuntan",
  cashier: "Kasir",
  sales_admin: "Admin penjualan",
  warehouse: "Staf gudang",
  member: "Pembaca",
  admin: "Admin lama (baca saja)",
};
export function canVisit(role: string | undefined, path: string) {
  if (!role || role === "owner" || ["/tim", "/profile"].includes(path))
    return true;
  if (["cashier", "sales_admin"].includes(role))
    return ["/sales", "/pelanggan", "/piutang"].includes(path);
  if (role === "warehouse")
    return ["/persediaan", "/products", "/supplier", "/purchases"].includes(
      path,
    );
  if (["accountant", "member", "admin"].includes(role))
    return ![
      "/impor-data",
      "/settings",
      "/langganan",
      "/pembayaran",
      "/system-check",
    ].includes(path);
  return false;
}
export function landing(role?: string) {
  return role && !Object.prototype.hasOwnProperty.call(labels, role)
    ? "/tim"
    : role === "warehouse"
      ? "/persediaan"
      : ["cashier", "sales_admin"].includes(role ?? "")
        ? "/sales"
        : "/";
}
