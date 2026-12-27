import { useRef, useState } from "react";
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
import { ExportTable } from "../financial-statements/components/ExportTable";
import {
  exportTable,
  type Table as Cells,
} from "../financial-statements/lib/tableExport";
import { Operations, panel, field } from "../operations/shared";
import { parseCsv, readSheet } from "../operations/bankStatement";
import { request } from "./api";

const names = {
  accounts: "Akun",
  products: "Produk",
  customers: "Pelanggan",
  suppliers: "Pemasok",
  opening: "Saldo awal",
};
type Dataset = keyof typeof names;
const hints: Record<Dataset, string> = {
  accounts:
    "Gunakan kode khusus 4–12 digit, jenis asset, liability, equity, revenue atau expense dan saldo normal debit atau credit. Kode sistem dicadangkan.",
  products:
    "Jenis barang atau jasa. Satuan pcs, box, gr, kg, liter, meter, unit, lusin, rim atau lainnya. Stok awal barang mencatat jurnal persediaan berdasarkan harga beli. Jangan impor ulang nilainya sebagai saldo awal.",
  opening:
    "Gunakan tanggal YYYY-MM-DD dan jumlah positif. Satu saldo per akun per tanggal. Periksa saldo sementara 3999 setelah impor.",
  customers:
    "Jenis individu, perusahaan atau lainnya. Nama harus unik. Simpan telepon dan NPWP sebagai teks.",
  suppliers:
    "Jenis individu, perusahaan atau lainnya. Nama harus unik. Simpan telepon dan NPWP sebagai teks.",
};
type Data = {
  verifiedBackupAt?: string | null;
  columns: Record<Dataset, string[]>;
  rows: Record<Dataset, Cells>;
  history: { dataset: Dataset; createdAt: string; count: number }[];
};
export function parseRows(raw: string[][], headers: string[]) {
  const [first, ...rows] = raw.filter((r) => r.some((v) => v?.trim()));
  if (
    !first ||
    first.length !== headers.length ||
    headers.some((v, i) => first[i]?.trim().toLowerCase() !== v)
  )
    throw Error("Judul kolom harus sesuai templat");
  if (!rows.length || rows.length > 250)
    throw Error("Gunakan 1–250 baris per berkas");
  return rows.map((row, i) => {
    if (row.length > headers.length)
      throw Error("Kolom berlebih pada baris " + (i + 2));
    return headers.map((_, j) => row[j]?.trim() ?? "");
  });
}
export default function DataTransfer() {
  return (
    <Operations title="Impor dan ekspor">
      {(company) => <Transfer id={company.id} />}
    </Operations>
  );
}
function Transfer({ id }: { id: string }) {
  const query = useQuery({
    queryKey: ["transfer", id],
    queryFn: () => request<Data>("/" + id + "/data"),
    retry: false,
  });
  const [dataset, setDataset] = useState<Dataset>("customers"),
    [preview, setPreview] = useState<string[][]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const file = useRef<HTMLInputElement>(null);
  if (query.error) return <p role="alert">{query.error.message}</p>;
  if (!query.data) return <p>Memuat data…</p>;
  const { columns, rows, history } = query.data;
  async function checkFile(f?: File) {
    setPreview([]);
    setError("");
    setMessage("");
    if (!f) return;
    setBusy(true);
    try {
      if (f.size > 1000000) throw Error("Ukuran maksimal 1 MB");
      const raw = /\.xlsx$/i.test(f.name)
        ? readSheet(new Uint8Array(await f.arrayBuffer()))
        : parseCsv(await f.text());
      const batch = parseRows(raw, columns[dataset]);
      await request("/" + id + "/data/preview", "POST", {
        dataset,
        rows: batch,
      });
      setPreview(batch);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      if (file.current) file.current.value = "";
    }
  }
  async function commit() {
    if (
      !confirm(
        "Simpan " +
          preview.length +
          " baris " +
          names[dataset] +
          " ke perusahaan ini?",
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      await request("/" + id + "/data/import", "POST", {
        dataset,
        rows: preview,
      });
      setMessage(preview.length + " baris berhasil disimpan");
      setPreview([]);
      await query.refetch();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className={panel}>
        <label>
          Jenis data
          <select
            className={field}
            disabled={busy}
            value={dataset}
            onChange={(e) => {
              setDataset(e.target.value as Dataset);
              setPreview([]);
              setMessage("");
              setError("");
            }}
          >
            {(Object.keys(names) as Dataset[]).map((k) => (
              <option key={k} value={k}>
                {names[k]}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap gap-3 items-center">
          <span>Ekspor {rows[dataset].length} baris</span>
          <ExportTable
            name={dataset}
            rows={() => [columns[dataset], ...rows[dataset]]}
          />
        </div>
        <p className="text-sm text-muted-foreground">
          Ekspor ini memuat kolom templat untuk pemindahan data. Riwayat
          transaksi, nilai buku stok dan konfigurasi gudang tidak disertakan.
        </p>
      </div>
      <div className={panel}>
        <h2 className="font-semibold">Tambah data dari CSV atau Excel</h2>
        <p>{hints[dataset]}</p>
        <Button
          variant="outline"
          onClick={() =>
            exportTable([columns[dataset]], "Templat_" + dataset, "Excel")
          }
        >
          Unduh templat Excel
        </Button>
        <Input
          disabled={busy}
          type="file"
          ref={file}
          accept=".csv,.xlsx"
          aria-label="Berkas impor"
          onChange={(e) => checkFile(e.target.files?.[0])}
        />
        <p className="text-sm">
          Maksimal 250 baris · 1 MB · lembar pertama. Data baru disimpan setelah
          konfirmasi.
        </p>
        {busy && <p role="status">Memproses…</p>}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {message && <p role="status">{message}</p>}
        {preview.length > 0 && (
          <>
            <p>{preview.length} baris lolos pemeriksaan</p>
            <div className="max-h-80 overflow-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    {columns[dataset].map((k) => (
                      <TableHead key={k}>{k}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {preview.map((r, i) => (
                    <TableRow key={i}>
                      {r.map((v, j) => (
                        <TableCell key={j}>{v}</TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => setPreview([])}
              >
                Batal
              </Button>
              <Button disabled={busy} onClick={commit}>
                Konfirmasi impor
              </Button>
            </div>
          </>
        )}
      </div>
      <div className={panel}>
        <h2 className="font-semibold">Cadangan dan pemulihan</h2>
        <p>{query.data.verifiedBackupAt
          ? "Cadangan terakhir yang diverifikasi oleh pengelola sistem pada " + new Date(query.data.verifiedBackupAt).toLocaleString("id-ID")
          : "Belum ada informasi cadangan terverifikasi dari pengelola sistem."}</p>
        <p>Ekspor hanya mencakup data yang dipilih. Untuk pemulihan, hentikan input dan hubungi pengelola sistem dengan nama perusahaan serta waktu terakhir data benar. Jangan impor ulang sebelum pemeriksaan selesai.</p>
      </div>
      <div className={panel}>
        <h2 className="font-semibold">Riwayat impor</h2>
        {history.map((r, i) => (
          <p key={i}>
            {new Date(r.createdAt).toLocaleString("id-ID")} · {names[r.dataset]}{" "}
            · {r.count} baris
          </p>
        ))}
      </div>
    </>
  );
}
