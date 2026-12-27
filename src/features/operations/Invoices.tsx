import { useState } from "react";
import { Link } from "react-router-dom";
import { todayInputValue } from "@/shared/lib/date";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableHead,
  TableBody,
  TableHeader,
  TableRow,
  TableCell,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { ExportTable } from "@/features/financial-statements/components/ExportTable";
import {
  Operations,
  useOperation,
  field,
  panel,
  money,
  type Scope,
} from "./shared";
import {
  bucket,
  buckets,
  invoices,
  type Documents,
  type Invoice,
} from "./invoiceData";

export function documentLines(
  company: Scope,
  r: Invoice,
  selling: boolean,
  all: Invoice[],
) {
  const members = r.group ? all.filter((item) => item.group === r.group) : [r];
  const active = members.filter((item) => !item.voided);
  const sum = (key: "total" | "tax" | "paid" | "remaining") =>
    active.reduce((n, item) => n + item[key], 0);

  return [
    company.name,
    company.address || "",
    selling ? "FAKTUR PENJUALAN" : "BUKTI PEMBELIAN",
    r.group || r.number,
    "Tanggal " +
      r.date +
      "   /   " +
      (r.cash ? "Tunai" : "Jatuh tempo " + (r.due || "—")),
    (selling ? "Pelanggan" : "Pemasok") + " · " + r.party,
    r.group ? "Faktur gabungan · " + members.length + " transaksi" : r.status,
    "",
    ...members.flatMap((item) => [
      (r.group ? item.number + " · " : "") + item.item,
      item.voided
        ? item.status
        : item.quantity +
          " × " +
          money(item.price) +
          " = " +
          money(item.quantity * item.price),
    ]),
    "Pajak " + money(sum("tax")),
    "Total " + money(sum("total")),
    ...(!active.length
      ? ["Tagihan tidak berlaku"]
      : [
          "Dibayar " + money(sum("paid")),
          "Sisa tagihan " + money(sum("remaining")),
        ]),
    ...members.flatMap((item) =>
      item.payments.map(
        (p) =>
          item.number +
          " · " +
          p.date +
          " · " +
          p.account +
          " · " +
          money(p.amount),
      ),
    ),
    ...(members.some((item) => item.mismatch)
      ? [
          "Periksa selisih dengan jurnal pembayaran sebelum menggunakan dokumen ini.",
        ]
      : []),
  ];
}
async function pdf(lines: string[], number: string) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF();
  let y = 22;
  lines.forEach((line, i) => {
    doc.setFontSize(i === 0 ? 18 : i === 2 ? 15 : 11);
    doc.setFont("helvetica", [0, 2, 3, 11, 13].includes(i) ? "bold" : "normal");
    doc.setTextColor(i === 2 ? 12 : 36, i === 2 ? 110 : 48, i === 2 ? 104 : 62);
    for (const part of doc.splitTextToSize(line, 170)) {
      if (y > 278) {
        doc.addPage();
        y = 20;
      }
      doc.text(part, 20, y);
      y += 7;
    }
    if ([1, 6, 11].includes(i)) {
      doc.setDrawColor(197, 209, 219);
      doc.line(20, y, 190, y);
      y += 8;
    }
  });
  doc.save(number.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80) + ".pdf");
}
export default function Invoices() {
  return (
    <Operations title="Faktur dan umur tagihan">
      {(company) => <Register company={company} />}
    </Operations>
  );
}
function Register({ company }: { company: Scope }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const { data, status, refresh, busy, save } = useOperation<Documents>(
    company.id,
    "documents",
  );
  const [selling, setSelling] = useState(true),
    [party, setParty] = useState(""),
    [age, setAge] = useState(-1),
    [search, setSearch] = useState(""),
    [selected, setSelected] = useState("");
  if (!data || status) return status;
  const today = todayInputValue(),
    all = invoices(data, selling, today);
  const parties = new Map(all.map((r) => [r.key, r.party]));
  const rows = all.filter(
    (r) =>
      (!party || r.key === party) &&
      [r.item, r.party, r.number, r.group]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const open = rows.filter((r) => r.remaining > 0);
  const visible =
    age === -1
      ? rows
      : open.filter((r) => age === -2 || (r.due && bucket(r.days) === age));
  const sum = (list: Invoice[]) => list.reduce((n, r) => n + r.remaining, 0);
  const totals = new Map<string, number[]>();
  for (const r of open) {
    const values = totals.get(r.key) ?? [0, 0, 0, 0, 0, 0];
    values[5] += r.remaining;
    if (r.due) values[bucket(r.days)] += r.remaining;
    totals.set(r.key, values);
  }
  const current = all.find((r) => r.id === selected);
  const selectedIds = visible
    .filter((r) => chosen.includes(r.id) && r.eligible)
    .map((r) => r.id);
  const combine = selling && company.role === "owner";
  const lines = current ? documentLines(company, current, selling, all) : [];
  const kind = selling ? "Piutang" : "Utang";
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {["Piutang", "Utang"].map((v, i) => (
          <Button
            key={v}
            variant={kind === v ? "default" : "outline"}
            onClick={() => {
              setChosen([]);
              setSelling(!i);
              setParty("");
              setAge(-1);
              setSearch("");
              setSelected("");
            }}
          >
            {v}
          </Button>
        ))}
        <Button variant="outline" disabled={busy} onClick={() => refresh()}>
          Perbarui
        </Button>
        <Button asChild variant="outline">
          <Link to={selling ? "/piutang" : "/hutang"}>Catat pembayaran</Link>
        </Button>
        <Button asChild>
          <Link to={selling ? "/sales" : "/purchases"}>Buat transaksi</Link>
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <select
          aria-label="Kontak"
          className={field}
          value={party}
          onChange={(e) => {
            setChosen([]);
            setParty(e.target.value);
          }}
        >
          <option value="">Semua {selling ? "pelanggan" : "pemasok"}</option>
          {[...parties].map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
        <Input
          placeholder="Cari nomor, nama atau barang"
          aria-label="Cari faktur"
          value={search}
          onChange={(e) => {
            setChosen([]);
            setSearch(e.target.value);
          }}
        />
      </div>
      <p className="text-sm text-muted-foreground">
        Sisa tagihan per {today}. Pilih kelompok umur untuk melihat rinciannya.
      </p>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
        {["Belum lunas", ...buckets].map((name, i) => {
          const id = i ? i - 1 : -2;
          return (
            <button
              key={name}
              aria-pressed={age === id}
              className={
                "rounded-xl border p-3 text-left " +
                (age === id ? "border-primary bg-primary/10" : "bg-card")
              }
              onClick={() => {
                setChosen([]);
                setAge(age === id ? -1 : id);
              }}
            >
              <div className="text-sm text-muted-foreground">{name}</div>
              <strong className="break-words">
                {money(
                  sum(
                    i
                      ? open.filter((r) => r.due && bucket(r.days) === id)
                      : open,
                  ),
                )}
              </strong>
            </button>
          );
        })}
      </div>
      <details className={panel}>
        <summary className="cursor-pointer font-medium">
          Saldo per {selling ? "pelanggan" : "pemasok"} · {totals.size}
        </summary>
        <ExportTable
          name={"Umur_" + kind + "_" + today}
          rows={() => [
            [company.name],
            [kind + " · " + today],
            ["Kontak", ...buckets, "Sisa"],
            ...[...totals].map(([key, v]) => [
              parties.get(key) || "Umum",
              ...v,
            ]),
          ]}
        />
        <Table>
          <TableHeader>
            <TableRow>
              {["Kontak", ...buckets, "Sisa"].map((h) => (
                <TableHead key={h}>{h}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {[...totals].map(([key, v]) => (
              <TableRow key={key}>
                <TableCell>
                  <button
                    className="text-primary underline"
                    onClick={() => {
                      setParty(key);
                      setChosen([]);
                      setAge(-1);
                    }}
                  >
                    {parties.get(key)}
                  </button>
                </TableCell>
                {v.map((n, i) => (
                  <TableCell key={i}>{money(n)}</TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </details>
      <div className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="outline" onClick={() => setAge(-1)}>
            Semua umur · {visible.length} dokumen
          </Button>
          <ExportTable
            name={kind + "_" + today}
            rows={() => [
              [company.name],
              [kind + " · " + today, parties.get(party) || "Semua kontak"],
              [
                "Dokumen",
                "Kontak",
                "Tanggal",
                "Tempo",
                "Total",
                "Dibayar",
                "Sisa",
                "Status",
              ],
              ...visible.map((r) => [
                r.group ? r.group + " / " + r.number : r.number,
                r.party,
                r.date,
                r.due,
                r.total,
                r.paid,
                r.remaining,
                r.status,
              ]),
              ["Sisa tagihan", sum(visible)],
              ["Riwayat pembayaran"],
              ...visible.flatMap((r) =>
                r.payments.map((p) => [r.number, p.date, p.account, p.amount]),
              ),
            ]}
          />
        </div>
        {combine && (
          <div className="flex flex-wrap gap-2 items-center text-sm">
            <Button
              disabled={
                busy || selectedIds.length < 2 || selectedIds.length > 100
              }
              variant="outline"
              onClick={() => {
                if (
                  !window.confirm(
                    "Gabungkan " +
                      selectedIds.length +
                      " penjualan terpilih secara permanen? Pembayaran tetap dicatat per transaksi.",
                  )
                )
                  return;
                save(
                  { suffix: "/bundle", body: { ids: selectedIds } },
                  { onSuccess: () => setChosen([]) },
                );
              }}
            >
              Gabungkan faktur ({selectedIds.length})
            </Button>
            <span>
              Pilih 2–100 penjualan dengan pelanggan, tanggal, metode dan jatuh
              tempo yang sama.
            </span>
          </div>
        )}
        <Table>
          <TableHeader>
            <TableRow>
              {[
                "Dokumen",
                "Kontak",
                "Jatuh tempo",
                "Status",
                "Dibayar",
                "Sisa",
              ].map((h) => (
                <TableHead key={h}>{h}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.map((r) => (
              <TableRow key={r.id}>
                <TableCell>
                  {combine && r.eligible && (
                    <input
                      type="checkbox"
                      aria-label={"Pilih " + r.number}
                      checked={chosen.includes(r.id)}
                      className="mr-2"
                      onChange={(e) =>
                        setChosen(
                          e.target.checked
                            ? [...chosen, r.id]
                            : chosen.filter((x) => x !== r.id),
                        )
                      }
                    />
                  )}
                  <button
                    className="text-primary underline"
                    onClick={() => setSelected(r.id)}
                  >
                    {r.group || r.number}
                  </button>
                  {r.group && <div>{r.number}</div>}
                  <div>{r.date}</div>
                </TableCell>
                <TableCell>{r.party}</TableCell>
                <TableCell>{r.due || "—"}</TableCell>
                <TableCell className={r.days ? "text-destructive" : ""}>
                  {r.status}
                  {r.mismatch ? " · Periksa jurnal" : ""}
                </TableCell>
                <TableCell>{money(r.paid)}</TableCell>
                <TableCell>{money(r.remaining)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!visible.length && <p>Tidak ada dokumen untuk pilihan ini.</p>}
      </div>
      <Dialog open={!!current} onOpenChange={(v) => !v && setSelected("")}>
        <DialogContent className="invoice-print">
          <DialogTitle>{current?.number}</DialogTitle>
          <DialogDescription>Rincian dokumen dan pembayaran</DialogDescription>
          <div className="space-y-2 break-words">
            {lines.map((line, i) => (
              <p
                key={i}
                className={
                  [0, 2, 11, 13].includes(i)
                    ? "border-t pt-2 font-semibold"
                    : ""
                }
              >
                {line}
              </p>
            ))}
          </div>
          <div className="flex gap-2 print:hidden">
            <Button variant="outline" onClick={() => window.print()}>
              Cetak
            </Button>
            <Button
              onClick={() =>
                current && pdf(lines, current.group || current.number)
              }
            >
              Unduh PDF
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
