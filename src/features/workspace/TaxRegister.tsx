import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableCell,
  TableRow,
} from "@/components/ui/table";
import { todayInputValue } from "@/shared/lib/date";
import { ExportTable } from "../financial-statements/components/ExportTable";
import { field, money, panel } from "../operations/shared";
import { request } from "./api";
type Doc = {
  date: string;
  number: string;
  party: string;
  npwp: string;
  side: string;
  code: string;
  vat: boolean;
  account: string;
  rate: number;
  base: number;
  amount: number;
  posted: number;
  issues: string[];
};
type Proof = {
  id: string;
  date: string;
  reference: string;
  kind: string;
  counterparty: string;
  direction: string;
  base: number;
  amount: number;
};
type Register = { documents: Doc[]; records: Proof[]; settlements: number };
export function TaxRegister({ id, role }: { id: string; role?: string }) {
  const [month, setMonth] = useState(todayInputValue().slice(0, 7)),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false);
  const path = "/" + id + "/tax-register";
  const { data, isError, refetch } = useQuery({
    queryKey: ["tax-register", id, month],
    queryFn: () => request<Register>(path + "?month=" + month),
    enabled: !!month,
    retry: false,
  });
  const docs = data?.documents ?? [];
  const sum = (side: string, key: "posted" | "amount") =>
    docs
      .filter((d) => d.side === side && d.vat)
      .reduce((n, d) => n + d[key], 0);
  const outgoing = sum("keluaran", "amount"),
    incoming = sum("masukan", "amount");
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const input = Object.fromEntries(new FormData(form));
    if (!confirm("Simpan bukti potong ke register tanpa membuat jurnal?"))
      return;
    setError("");
    setSaving(true);
    try {
      await request(path, "POST", {
        ...input,
        base: Number(input.base),
        amount: Number(input.amount),
      });
      form.reset();
      setMonth(String(input.date).slice(0, 7));
      await refetch();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className={panel}>
      <div className="flex flex-wrap gap-3 items-center justify-between">
        <h2 className="text-lg font-semibold">
          Rekonsiliasi PPN dan bukti potong
        </h2>
        <Input
          type="month"
          aria-label="Masa pajak"
          className="w-auto"
          value={month}
          onChange={(e) => setMonth(e.target.value)}
        />
        <Button variant="outline" onClick={() => refetch()} disabled={!month}>
          Perbarui
        </Button>
      </div>
      {isError ? (
        <p role="alert">Register tidak dapat dimuat.</p>
      ) : !data ? (
        <p>{month ? "Memuat…" : "Pilih masa pajak"}</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              ["PPN keluaran", outgoing],
              ["PPN masukan", incoming],
              ["Selisih dokumen", outgoing - incoming],
            ].map(([label, n]) => (
              <div className={panel} key={label}>
                {label}
                <p className="font-semibold">{money(Number(n))}</p>
              </div>
            ))}
          </div>
          <p>
            Selisih dokumen dengan jurnal terkait · Keluaran{" "}
            {money(outgoing - sum("keluaran", "posted"))} · Masukan{" "}
            {money(incoming - sum("masukan", "posted"))}
          </p>
          <p className="text-sm text-muted-foreground">
            Kode PPN/VAT termasuk retur. Pembayaran semua jenis pajak bulan ini{" "}
            {money(data.settlements)}. Selisih dokumen belum memperhitungkan
            kelayakan kredit pajak.
          </p>
          <div className="flex gap-3 flex-wrap items-center">
            <span>
              {docs.filter((d) => d.issues.length).length} dokumen perlu
              diperiksa
            </span>
            <ExportTable
              name={"Telaah_pajak_" + month}
              rows={() => [
                [
                  "Tanggal",
                  "Dokumen",
                  "Jenis",
                  "Kontak",
                  "NPWP",
                  "Kode",
                  "DPP",
                  "Tarif %",
                  "Pajak",
                  "Akun",
                  "Jurnal",
                  "Pemeriksaan",
                ],
                ...docs.map((d) => [
                  d.date.slice(0, 10),
                  d.number || "",
                  d.side,
                  d.party || "",
                  d.npwp || "",
                  d.code || "",
                  d.base,
                  d.rate,
                  d.amount,
                  d.account,
                  d.posted,
                  d.issues.join(", "),
                ]),
              ]}
            />
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                {[
                  "Dokumen",
                  "Jenis",
                  "Pajak",
                  "Akun",
                  "Jurnal",
                  "Pemeriksaan",
                ].map((h) => (
                  <TableHead key={h}>{h}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {docs.map((d, i) => (
                <TableRow key={i}>
                  <TableCell>
                    {d.number || "—"} · {d.party}
                  </TableCell>
                  <TableCell>{d.side}</TableCell>
                  <TableCell>{money(d.amount)}</TableCell>
                  <TableCell>{d.account}</TableCell>
                  <TableCell>{money(d.posted)}</TableCell>
                  <TableCell>{d.issues.join(" · ") || "Sesuai"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="text-sm">
            Ekspor untuk pemeriksaan internal. Untuk pelaporan gunakan{" "}
            <a
              className="underline text-primary"
              href="https://pajak.go.id/id/kenali-coretax/spt-tahunan/template-xml"
              target="_blank"
              rel="noreferrer"
            >
              templat dan konverter resmi DJP
            </a>
            .
          </p>
          <div className="flex flex-wrap gap-3 items-center">
            <h3 className="font-semibold">
              Register bukti potong · {data.records.length}
            </h3>
            <ExportTable
              name={"Bukti_potong_" + month}
              rows={() => [
                [
                  "Tanggal",
                  "Nomor",
                  "Jenis",
                  "Pihak",
                  "Arah",
                  "Dasar",
                  "Potongan",
                ],
                ...data.records.map((r) => [
                  r.date.slice(0, 10),
                  r.reference,
                  r.kind,
                  r.counterparty,
                  r.direction === "incoming" ? "Diterima" : "Diterbitkan",
                  r.base,
                  r.amount,
                ]),
              ]}
            />
          </div>
          {data.records.map((r) => (
            <p key={r.id} className="text-sm">
              {r.date.slice(0, 10)} · {r.reference} · {r.counterparty} ·{" "}
              {r.kind} ·{" "}
              {r.direction === "incoming" ? "Diterima" : "Diterbitkan"} ·{" "}
              {money(r.amount)}
            </p>
          ))}
          {["owner", "accountant"].includes(role ?? "") && (
            <details>
              <summary className="cursor-pointer text-primary">
                Tambah bukti potong
              </summary>
              <form onSubmit={save} className="mt-3 grid gap-3 sm:grid-cols-2">
                <label>
                  Tanggal
                  <Input
                    required
                    type="date"
                    name="date"
                    max={todayInputValue()}
                    defaultValue={todayInputValue()}
                  />
                </label>
                <label>
                  Arah
                  <select name="direction" className={field}>
                    <option value="incoming">Diterima</option>
                    <option value="outgoing">Diterbitkan</option>
                  </select>
                </label>
                <label>
                  Nomor bukti
                  <Input required name="reference" maxLength={100} />
                </label>
                <label>
                  Jenis PPh
                  <Input
                    required
                    name="kind"
                    placeholder="PPh 23"
                    maxLength={50}
                  />
                </label>
                <label>
                  Pihak terkait
                  <Input required name="counterparty" maxLength={150} />
                </label>
                <label>
                  Dasar pemotongan (Rp)
                  <Input required type="number" min="1" name="base" />
                </label>
                <label>
                  Potongan (Rp)
                  <Input required type="number" min="1" name="amount" />
                </label>
                <Button className="self-end" disabled={saving}>
                  Simpan bukti
                </Button>
                <p className="text-sm">
                  Pencatatan bukti tidak membuat jurnal otomatis.
                </p>
                {error && <p role="alert">{error}</p>}
              </form>
            </details>
          )}
        </>
      )}
    </div>
  );
}
