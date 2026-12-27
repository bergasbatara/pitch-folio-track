import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
} from "@/components/ui/table";
import {
  Operations,
  field,
  panel,
  money,
  useOperation,
  type Scope,
} from "./shared";
import { ExportTable } from "@/features/financial-statements/components/ExportTable";

type Product = {
  id: string;
  name: string;
  code: string | null;
  barcode: string | null;
  stock: number;
  minimumStock: number;
  buyPrice: number;
  inventoryValue: string | null;
  updatedAt: string;
  warehouses: { name: string; quantity: number }[];
  stockEvents: {
    id: number;
    quantity: number;
    reason: string;
    date: string;
    balance: number;
    value: string;
    valueChange: number;
  }[];
};
export default function Stock() {
  return (
    <Operations title="Persediaan">
      {(company) => <Inventory company={company} />}
    </Operations>
  );
}
function Inventory({ company }: { company: Scope }) {
  const { data, status, busy, save, refresh } = useOperation<Product[]>(
    company.id,
    "stock",
  );
  const [search, setSearch] = useState(""),
    [id, setId] = useState(""),
    [action, setAction] = useState("count");
  if (status || !data) return status;
  const items = data.filter((p) =>
    [p.name, p.code, p.barcode].some((v) =>
      v?.toLowerCase().includes(search.trim().toLowerCase()),
    ),
  );
  const p = items.find((p) => p.id === id) ?? items[0];
  const low = data.filter((r) => r.stock <= r.minimumStock);
  const unverified = data.filter((r) => r.stock && r.inventoryValue == null);
  const main = p
    ? p.stock - p.warehouses.reduce((s, w) => s + w.quantity, 0)
    : 0;
  const first = p?.stockEvents[p.stockEvents.length - 1];
  return (
    <>
      <div className={panel}>
        <div className="flex flex-wrap justify-between gap-3">
          <div>
            Nilai persediaan terverifikasi
            <div className="text-2xl font-semibold">
              {money(data.reduce((s, r) => s + Number(r.inventoryValue), 0))}
            </div>
          </div>
          <Button variant="outline" disabled={busy} onClick={() => refresh()}>
            Perbarui
          </Button>
        </div>
        {unverified.length > 0 && (
          <p role="alert">
            {unverified.length} produk belum dinilai. Verifikasi melalui menu
            Produk.
          </p>
        )}
        <details>
          <summary className="cursor-pointer text-amber-700">
            {low.length} produk mencapai batas minimum
          </summary>
          {low.map((r) => (
            <button
              key={r.id}
              className="block py-1 text-primary"
              onClick={() => {
                setSearch("");
                setId(r.id);
              }}
            >
              {r.name} · {r.stock} / {r.minimumStock}
            </button>
          ))}
        </details>
      </div>
      <div className="grid gap-2 md:grid-cols-2">
        <Input
          aria-label="Cari produk"
          placeholder="Cari nama, kode atau pindai barcode"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setId("");
          }}
        />
        <select
          className={field}
          aria-label="Produk"
          value={p?.id ?? ""}
          onChange={(e) => setId(e.target.value)}
        >
          {items.map((r) => (
            <option key={r.id} value={r.id}>
              {r.code} · {r.name} ({r.stock})
            </option>
          ))}
        </select>
      </div>
      {!p ? (
        <p>Barang tidak ditemukan.</p>
      ) : (
        <>
          <div className="grid gap-4 xl:grid-cols-2">
            <div className={panel}>
              <h2 className="font-semibold">
                {p.name} · {p.stock} unit
              </h2>
              <p>
                Nilai{" "}
                {p.inventoryValue == null && p.stock
                  ? "belum diverifikasi"
                  : money(Number(p.inventoryValue))}{" "}
                · Minimum {p.minimumStock}
              </p>
              <p>Barcode · {p.barcode || "—"}</p>
              <div className="border-t pt-3">Utama · {main}</div>
              {p.warehouses.map((w) => (
                <div key={w.name}>
                  {w.name} · {w.quantity}
                </div>
              ))}
              <p className="text-sm text-muted-foreground">
                Pembelian, penjualan dan opname menggunakan gudang utama.
                Pindahkan barang dari gudang lain sebelum dijual.
              </p>
            </div>
            {company.role === "owner" && (
              <form
                key={p.id + p.updatedAt + action}
                className={panel}
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = new FormData(e.currentTarget);
                  const quantity = Number(form.get("quantity")),
                    reason = String(form.get("reason") || "Pengaturan").trim();
                  if (
                    action === "count" &&
                    !window.confirm(
                      "Catat stok utama " +
                        main +
                        " → " +
                        quantity +
                        "? Selisih akan dijurnal otomatis.",
                    )
                  )
                    return;
                  save({
                    suffix: "/" + p.id,
                    body: {
                      version: p.updatedAt,
                      action,
                      quantity,
                      reason,
                      barcode: form.get("barcode") || undefined,
                      direction: form.get("direction") || undefined,
                      unitCost: Number(form.get("cost")) || undefined,
                    },
                  });
                }}
              >
                <select
                  className={field}
                  aria-label="Tindakan stok"
                  value={action}
                  onChange={(e) => setAction(e.target.value)}
                >
                  <option value="count">Stok opname · Utama</option>
                  <option value="transfer">Pindah gudang</option>
                  <option value="settings">Barcode dan batas minimum</option>
                </select>
                {action === "transfer" && (
                  <select name="direction" aria-label="Arah" className={field}>
                    <option value="out">Dari Utama ke gudang lain</option>
                    <option value="in">Ke Utama dari gudang lain</option>
                  </select>
                )}
                {action === "settings" ? (
                  <label className="block">
                    Barcode
                    <Input
                      name="barcode"
                      maxLength={64}
                      defaultValue={p.barcode ?? ""}
                    />
                  </label>
                ) : (
                  <label className="block">
                    {action === "transfer"
                      ? "Nama gudang lain"
                      : "Alasan atau catatan pemeriksaan"}
                    <Input
                      name="reason"
                      required
                      maxLength={120}
                      pattern=".*\S.*"
                    />
                  </label>
                )}
                <label className="block">
                  {action === "settings"
                    ? "Batas minimum"
                    : action === "count"
                      ? "Jumlah fisik di Utama"
                      : "Jumlah dipindahkan"}
                  <Input
                    type="number"
                    min={action === "transfer" ? 1 : 0}
                    step="1"
                    required
                    name="quantity"
                    defaultValue={
                      action === "settings" ? p.minimumStock : undefined
                    }
                  />
                </label>
                {action === "count" && !p.stock && (
                  <label className="block">
                    Biaya per unit jika stok bertambah (Rp)
                    <Input
                      name="cost"
                      type="number"
                      min="1"
                      defaultValue={p.buyPrice || undefined}
                    />
                  </label>
                )}
                <Button disabled={busy}>Simpan</Button>
              </form>
            )}
          </div>
          <div className={panel}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Kartu stok · {p.name}</h2>
              <ExportTable
                name="Kartu_stok"
                rows={() => [
                  [company.name],
                  [p.name],
                  [
                    "Tanggal",
                    "Keterangan",
                    "Mutasi",
                    "Saldo",
                    "Perubahan nilai",
                    "Nilai akhir",
                  ],
                  ...p.stockEvents.map((r) => [
                    r.date.slice(0, 10),
                    r.reason,
                    r.quantity,
                    r.balance,
                    r.valueChange,
                    Number(r.value),
                  ]),
                ]}
              />
            </div>
            <p className="text-sm text-muted-foreground">
              Saldo sebelum mutasi pertama ·{" "}
              {first ? first.balance - first.quantity : p.stock} unit. Riwayat
              sebelum kartu stok diaktifkan tidak dirinci.
            </p>
            <Table>
              <TableHeader>
                <TableRow>
                  {[
                    "Tanggal",
                    "Keterangan",
                    "Mutasi",
                    "Saldo",
                    "Perubahan nilai",
                    "Nilai akhir",
                  ].map((h) => (
                    <TableHead key={h}>{h}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {p.stockEvents.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>{r.date.slice(0, 10)}</TableCell>
                    <TableCell>{r.reason}</TableCell>
                    <TableCell>{r.quantity}</TableCell>
                    <TableCell>{r.balance}</TableCell>
                    <TableCell>{money(r.valueChange)}</TableCell>
                    <TableCell>{money(Number(r.value))}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </>
  );
}
