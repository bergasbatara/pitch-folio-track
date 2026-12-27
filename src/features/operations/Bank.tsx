import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
  TableCell,
} from "@/components/ui/table";
import { useAccounts } from "@/features/accounts/hooks/useAccounts";
import { useJournals } from "@/features/journals/hooks/useJournals";
import {
  Operations,
  field,
  panel,
  money,
  useOperation,
  type Scope,
} from "./shared";
import {
  template,
  candidates,
  normalize,
  parseCsv,
  readSheet,
  type StatementRow,
} from "./bankStatement";
import { ExportTable } from "@/features/financial-statements/components/ExportTable";
type Match = {
  statementKey: string;
  lineId: string;
  accountId: string;
  amount: number;
  date: string;
  description: string;
};
export default function Bank() {
  return (
    <Operations title="Rekonsiliasi bank">
      {(company) => <Workspace company={company} />}
    </Operations>
  );
}
function Workspace({ company }: { company: Scope }) {
  const { data, status, busy, save } = useOperation<Match[]>(
    company.id,
    "bank",
  );
  const { accounts, error: accountError, isLoading } = useAccounts(company.id);
  const { entries, loadError, isLoading: loading } = useJournals(company.id);
  const [id, setId] = useState(""),
    [rows, setRows] = useState<StatementRow[]>([]),
    [error, setError] = useState(""),
    [page, setPage] = useState(0);
  const [closing, setClosing] = useState("");
  const [through, setThrough] = useState("");
  const request = useRef(0);
  if (status || !data) return status;
  if (accountError || loadError)
    return <p role="alert">{accountError || loadError}</p>;
  if (isLoading || loading) return <p>Memuat rekening…</p>;
  const banks = accounts.filter((a) => a.isCash && a.code !== "1001");
  const accountId = id || banks[0]?.id;
  if (!accountId) return <p>Tambahkan rekening bank di menu Akun.</p>;
  const matches = data.filter((m) => m.accountId === accountId);
  const linked = new Set(matches.map((m) => m.lineId)),
    byRef = new Map(matches.map((m) => [m.statementKey, m]));
  const lines = entries
    .filter((e) => e.status === "posted")
    .flatMap((e) =>
      e.lines
        .filter((l) => l.accountId === accountId)
        .map((l) => ({
          lineId: l.id,
          date: e.date.slice(0, 10),
          amount: l.debit - l.credit,
          memo: e.memo || l.memo || "Jurnal",
        })),
    );
  const lookup = new Map(lines.map((l) => [l.lineId, l]));
  const free = lines.filter((l) => !linked.has(l.lineId));
  const pending = rows.filter(
    (r) => byRef.get(r.date + "|" + r.reference)?.amount !== r.amount,
  );
  const lastDate = rows.reduce(
    (day, row) => (day > row.date ? day : row.date),
    "",
  );
  const book = lines.reduce(
    (sum, line) => sum + (line.date <= (through || lastDate) ? line.amount : 0),
    0,
  );
  const difference =
    closing !== "" && Number.isSafeInteger(Number(closing))
      ? Number(closing) - book
      : null;
  const owner = company.role === "owner";
  return (
    <>
      <div className={panel}>
        <select
          value={accountId}
          className={field}
          aria-label="Rekening bank"
          onChange={(e) => {
            request.current++;
            setId(e.target.value);
            setRows([]);
            setClosing("");
            setThrough("");
            setError("");
            setPage(0);
          }}
        >
          {banks.map((a) => (
            <option value={a.id} key={a.id}>
              {a.code} · {a.name}
            </option>
          ))}
        </select>
        <p className="text-sm">
          Impor CSV atau XLSX (lembar pertama, maksimal 2 MB). Gunakan tanggal
          YYYY-MM-DD, referensi unik per hari dan nominal rupiah bulat. Uang
          keluar bernilai negatif.
        </p>
        <a
          className="text-primary underline"
          href={"data:text/csv;charset=utf-8," + encodeURIComponent(template)}
          download="contoh-mutasi.csv"
        >
          Unduh contoh CSV
        </a>
        <Input
          key={accountId}
          aria-label="Mutasi bank"
          type="file"
          accept=".csv,.xlsx"
          onChange={async (e) => {
            const seq = ++request.current;
            const file = e.target.files?.[0];
            setError("");
            setRows([]);
            setClosing("");
            setThrough("");
            setPage(0);
            if (!file) return;
            try {
              if (file.size > 2000000) throw Error("Berkas melebihi 2 MB");
              const raw = /\.xlsx$/i.test(file.name)
                ? readSheet(new Uint8Array(await file.arrayBuffer()))
                : parseCsv(await file.text());
              if (seq === request.current) setRows(normalize(raw));
            } catch (err) {
              if (seq === request.current)
                setError(
                  err instanceof Error ? err.message : "Periksa format berkas",
                );
            }
          }}
        />
        <p className="text-sm text-muted-foreground">
          Hanya pasangan yang dikonfirmasi pemilik disimpan. Pencocokan tidak
          membuat jurnal. Pilih nominal yang sama dalam selisih tujuh hari.
        </p>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
      </div>
      {rows.length > 0 && (
        <div className={panel}>
          <h2 className="font-semibold">
            {rows.length - pending.length} dari {rows.length} cocok ·{" "}
            {pending.length} perlu diperiksa
          </h2>
          <p>
            Mutasi neto belum cocok ·{" "}
            {money(pending.reduce((s, r) => s + r.amount, 0))}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              Tanggal akhir rekening koran
              <Input
                type="date"
                min={lastDate}
                value={through || lastDate}
                onChange={(e) => setThrough(e.target.value)}
              />
            </label>
            <label>
              Saldo akhir rekening koran (Rp)
              <Input
                type="number"
                step="1"
                value={closing}
                onChange={(e) => setClosing(e.target.value)}
              />
            </label>
          </div>
          {through && through < lastDate ? (
            <p role="alert">Tanggal akhir mendahului mutasi terakhir.</p>
          ) : (
            <p>
              Saldo buku besar · {money(book)}{" "}
              {difference !== null && (
                <strong
                  className={difference ? "text-amber-700" : "text-emerald-700"}
                >
                  {" "}
                  · Selisih {money(difference)}
                </strong>
              )}
            </p>
          )}
          <ExportTable
            name="Mutasi_bank"
            rows={() => [
              ["Tanggal", "Referensi", "Keterangan", "Nominal", "Status"],
              ...rows.map((r) => [
                r.date,
                r.reference,
                r.description,
                r.amount,
                pending.includes(r) ? "Periksa" : "Cocok",
              ]),
            ]}
          />
          <Table>
            <TableHeader>
              <TableRow>
                {["Tanggal", "Mutasi", "Nominal", "Jurnal"].map((h) => (
                  <TableHead key={h}>{h}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.slice(page * 30, page * 30 + 30).map((r) => {
                const key = r.date + "|" + r.reference,
                  m = byRef.get(key),
                  options = candidates(r, free);
                return (
                  <TableRow key={key}>
                    <TableCell>{r.date}</TableCell>
                    <TableCell>
                      {r.reference} · {r.description}
                    </TableCell>
                    <TableCell>{money(r.amount)}</TableCell>
                    <TableCell className="min-w-64">
                      {m ? (
                        m.amount === r.amount ? (
                          "Cocok"
                        ) : (
                          "Nominal berbeda untuk referensi ini"
                        )
                      ) : !options.length ? (
                        "Tidak ada kandidat"
                      ) : (
                        <form
                          className="flex flex-wrap gap-2"
                          key={options.map((o) => o.lineId).join()}
                          onSubmit={(e) => {
                            e.preventDefault();
                            const lineId = String(
                              new FormData(e.currentTarget).get("line"),
                            );
                            if (
                              window.confirm(
                                "Cocokkan " +
                                  r.reference +
                                  " dengan " +
                                  lookup.get(lineId)?.memo +
                                  " (" +
                                  money(r.amount) +
                                  ")?",
                              )
                            )
                              save({ body: { ...r, accountId, lineId } });
                          }}
                        >
                          <select
                            name="line"
                            className={field}
                            required
                            aria-label={"Jurnal " + r.reference}
                            defaultValue=""
                          >
                            <option value="">
                              Pilih dari {options.length} kandidat
                            </option>
                            {options.map((o) => (
                              <option key={o.lineId} value={o.lineId}>
                                {o.date} · {o.memo}
                              </option>
                            ))}
                          </select>
                          {owner && (
                            <Button size="sm" disabled={busy}>
                              Cocokkan
                            </Button>
                          )}
                        </form>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          {rows.length > 30 && (
            <div className="flex gap-3">
              <Button
                variant="outline"
                disabled={!page}
                onClick={() => setPage(page - 1)}
              >
                Sebelumnya
              </Button>
              <Button
                disabled={(page + 1) * 30 >= rows.length}
                onClick={() => setPage(page + 1)}
              >
                Berikutnya
              </Button>
            </div>
          )}
        </div>
      )}
      <details className={panel}>
        <summary className="cursor-pointer">
          Jurnal belum cocok · {free.length}
        </summary>
        {free.map((l) => (
          <p key={l.lineId}>
            {l.date} · {l.memo} · {money(l.amount)}
          </p>
        ))}
      </details>
      <div className={panel}>
        <h2 className="font-semibold">Pasangan tersimpan · {matches.length}</h2>
        {matches.map((m) => (
          <div
            key={m.lineId}
            className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm"
          >
            <div className="break-all">
              {m.statementKey.replace("|", " · ")} · {m.description} ·{" "}
              {money(m.amount)}
              <p>{lookup.get(m.lineId)?.memo ?? "Periksa jurnal sumber"}</p>
            </div>
            {owner && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  window.confirm(
                    "Lepaskan pasangan ini? Jurnal tetap tersimpan.",
                  ) && save({ suffix: "/" + m.lineId, remove: true })
                }
              >
                Lepaskan
              </Button>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
