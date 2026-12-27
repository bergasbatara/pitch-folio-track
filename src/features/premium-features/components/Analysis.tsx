import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { request } from "@/features/workspace/api";
import { Operations, panel, money, field } from "@/features/operations/shared";
import { ExportTable } from "@/features/financial-statements/components/ExportTable";
import type { Table } from "@/features/financial-statements/lib/tableExport";
import { margin, project, shift, type Period } from "../model";
import {
  LineChart,
  Line,
  ResponsiveContainer,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
} from "recharts";

const titles = {
  trends: "Analisis Tren",
  advanced: "Analisis Lanjutan",
  forecast: "Modeling & Proyeksi",
  "audit-draft": "Draf Audit",
  insights: "Insight",
};
type Mode = keyof typeof titles;
type Detail = Period & {
  accounts: {
    code: string;
    name: string;
    type: string;
    debit: number;
    credit: number;
  }[];
  debit: number;
  credit: number;
};
const pct = (n: number | null) =>
  n === null
    ? "—"
    : n.toLocaleString("id-ID", { maximumFractionDigits: 2 }) + "%";
function Grid({ name, rows }: { name: string; rows: Table }) {
  return (
    <section className={panel}>
      <div className="flex flex-wrap justify-between gap-3">
        <h2 className="font-semibold">{name}</h2>
        <ExportTable rows={() => [[name], ...rows]} name={name} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-right tabular-nums">
          <thead>
            <tr>
              {rows[0].map((cell) => (
                <th
                  className="p-2 first:text-left whitespace-nowrap"
                  key={cell}
                >
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(1).map((row, i) => (
              <tr key={i} className="border-t even:bg-muted/40">
                {row.map((v, j) => (
                  <td className="p-2 first:text-left whitespace-nowrap" key={j}>
                    {typeof v === "number" ? money(v) : v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
function Forecast({ rows }: { rows: Period[] }) {
  const [sales, setSales] = useState("2"),
    [cost, setCost] = useState("1"),
    [months, setMonths] = useState(6);
  if (!rows.every((p) => p.active))
    return (
      <p>
        Proyeksi membutuhkan tiga bulan berturut-turut dengan jurnal terposting.
      </p>
    );
  const scenarios = [
    ["Dasar", 0, 0],
    [
      "Pendapatan " + sales + "% · Beban " + cost + "%",
      Number(sales),
      Number(cost),
    ],
  ] as const;
  const result = scenarios.map(
    ([name, s, c]) => [name, project(rows, s, c, months)] as const,
  );
  return (
    <>
      <div className={panel}>
        <p>
          Basis perhitungan adalah rata-rata bulanan {rows[0].month} hingga{" "}
          {rows[2].month}. Pertumbuhan diterapkan majemuk setiap bulan. Skenario
          dasar memakai pertumbuhan nol. Hasil berupa simulasi.
        </p>
        <div className="grid gap-3 md:grid-cols-3">
          <label>
            Pertumbuhan pendapatan (%)
            <input
              type="number"
              min="-100"
              max="100"
              step="0.1"
              className={field}
              value={sales}
              onChange={(e) => setSales(e.target.value)}
            />
          </label>
          <label>
            Pertumbuhan beban (%)
            <input
              type="number"
              min="-100"
              max="100"
              step="0.1"
              className={field}
              value={cost}
              onChange={(e) => setCost(e.target.value)}
            />
          </label>
          <label>
            Jangka waktu
            <select
              className={field}
              value={months}
              onChange={(e) => setMonths(+e.target.value)}
            >
              {[3, 6, 12].map((n) => (
                <option key={n} value={n}>
                  {n} bulan
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {!sales || !cost || !result[1][1].length ? (
        <p role="alert">Masukkan persentase dari −100 sampai 100.</p>
      ) : (
        <Grid
          name={"Proyeksi setelah " + rows[2].month}
          rows={[
            ["Bulan", "Skenario", "Pendapatan", "Beban", "Laba bersih"],
            ...result.flatMap(([name, series]) =>
              series.map((p) => [
                p.month,
                name,
                p.revenue,
                p.expense,
                p.profit,
              ]),
            ),
          ]}
        />
      )}
    </>
  );
}
function Results({ data, mode }: { data: Detail[] | Detail; mode: Mode }) {
  if (!Array.isArray(data)) {
    if (!data.active) return <p>Belum ada jurnal terposting pada bulan ini.</p>;
    const { accounts, debit, credit, month } = data;
    return (
      <>
        <div className={panel}>
          <p>
            Kertas kerja internal berdasarkan mutasi jurnal terposting. Draf ini
            belum diperiksa auditor.
          </p>
          <p>
            Selisih debit dan kredit <strong>{money(debit - credit)}</strong> ·
            Laba bersih <strong>{money(data.profit)}</strong>
          </p>
          <p>
            Periksa bukti transaksi, rekonsiliasi bank, saldo awal dan jurnal
            penyesuaian sebelum diserahkan.
          </p>
        </div>
        <Grid
          name={"Draf audit · " + month}
          rows={[
            ["Kode", "Akun", "Debit", "Kredit"],
            ...accounts.map((a) => [a.code, a.name, a.debit, a.credit]),
            ["Total", "", debit, credit],
            ["Selisih", "", debit - credit, ""],
            ["Laba bersih", "", data.profit, ""],
          ]}
        />
      </>
    );
  }
  const last = data[data.length - 1],
    prev = data[data.length - 2];
  if (mode === "forecast") return <Forecast rows={data} />;
  if (!data.some((p) => p.active))
    return <p>Belum ada jurnal terposting untuk periode ini.</p>;
  if (mode === "insights")
    return (
      <section className={panel}>
        <h2 className="font-semibold">Kinerja {last.month}</h2>
        {!last.active ? (
          <p>Belum ada jurnal terposting bulan ini.</p>
        ) : (
          <>
            <p>
              Laba bersih {money(last.profit)} · Margin {pct(margin(last))}
            </p>
            <p>
              {prev.active
                ? "Perubahan laba dari " +
                  prev.month +
                  " sebesar " +
                  money(last.profit - prev.profit) +
                  ". " +
                  (last.profit < prev.profit
                    ? last.expense > prev.expense
                      ? "Periksa kenaikan beban sebesar " +
                        money(last.expense - prev.expense) +
                        "."
                      : "Periksa penurunan pendapatan."
                    : "")
                : "Bulan sebelumnya belum memiliki jurnal pembanding."}
            </p>
            <p>
              Perubahan kas {money(last.cash)}.{" "}
              {last.cash < 0 &&
                "Tinjau jadwal pembayaran dan piutang jatuh tempo."}
            </p>
          </>
        )}
      </section>
    );
  if (mode === "advanced") {
    if (!last.active)
      return <p>Pilih bulan dengan jurnal terposting untuk dianalisis.</p>;
    const prior = data.slice(0, -1).filter((p) => p.active);
    const avg = prior.length
      ? Math.round(prior.reduce((s, p) => s + p.profit, 0) / prior.length)
      : null;
    const costs = [
      ...last.accounts,
      ...prev.accounts
        .filter(
          (a) => !last.accounts.some((current) => current.code === a.code),
        )
        .map((a) => ({ ...a, debit: 0, credit: 0 })),
    ]
      .filter((a) => a.type === "expense")
      .sort((a, b) => b.debit - b.credit - (a.debit - a.credit));
    return (
      <>
        <section className={panel}>
          <p>
            Margin bersih {pct(margin(last))} · Selisih perubahan kas dan laba{" "}
            {money(last.cash - last.profit)}
          </p>
          <p>
            {avg === null
              ? "Belum ada riwayat pembanding."
              : "Laba " +
                money(last.profit) +
                " dibanding rata-rata " +
                prior.length +
                " bulan aktif sebelumnya " +
                money(avg) +
                " (selisih " +
                money(last.profit - avg) +
                ")."}
          </p>
        </section>
        <Grid
          name={"Komposisi beban · " + last.month}
          rows={[
            ["Akun", "Beban neto", "Porsi beban", "Perubahan bulanan"],
            ...costs.map((a) => {
              const n = a.debit - a.credit,
                b = prev.accounts.find((item) => item.code === a.code);
              return [
                a.code + " " + a.name,
                n,
                pct(last.expense > 0 ? (100 * n) / last.expense : null),
                prev.active ? n - (b ? b.debit - b.credit : 0) : "—",
              ];
            }),
          ]}
        />
      </>
    );
  }
  return (
    <>
      <div className={panel}>
        <ResponsiveContainer width="100%" height={260}>
          <LineChart
            data={data.map((p) => (p.active ? p : { month: p.month }))}
          >
            <XAxis dataKey="month" minTickGap={20} />
            <YAxis
              tickFormatter={(n) =>
                new Intl.NumberFormat("id-ID", { notation: "compact" }).format(
                  n,
                )
              }
            />
            <Tooltip formatter={(n) => money(Number(n))} />
            <Legend />
            {["Pendapatan", "Beban", "Laba"].map((name, i) => (
              <Line
                key={name}
                name={name}
                dataKey={["revenue", "expense", "profit"][i]}
                stroke={["#2563eb", "#d97706", "#059669"][i]}
                strokeWidth={2}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <Grid
        name={"Tren 12 bulan · " + last.month}
        rows={[
          [
            "Bulan",
            "Pendapatan",
            "Beban",
            "Laba bersih",
            "Margin",
            "Perubahan kas",
          ],
          ...data.map((p) =>
            p.active
              ? [
                  p.month,
                  p.revenue,
                  p.expense,
                  p.profit,
                  pct(margin(p)),
                  p.cash,
                ]
              : [p.month, "—", "—", "—", "—", "—"],
          ),
        ]}
      />
    </>
  );
}
export function Analysis({ id, mode }: { id: string; mode: Mode }) {
  const today = new Date().toISOString().slice(0, 7);
  const [month, setMonth] = useState(
    mode === "forecast" ? shift(today, -1) : today,
  );
  const query = useQuery({
    queryKey: ["analytics", id, mode, month],
    queryFn: () =>
      request<Detail[] | Detail>(
        "/" + id + "/reports/" + mode + "?month=" + month,
      ),
    enabled: !!month,
    retry: false,
  });
  return (
    <div className="space-y-4">
      <label className="block max-w-xs">
        Bulan akhir
        <input
          className={field}
          type="month"
          value={month}
          max={today}
          min="2000-01"
          onChange={(e) => setMonth(e.target.value)}
        />
      </label>
      {month === today && (
        <p className="text-sm text-muted-foreground">
          Bulan berjalan belum selesai. Perbandingan dapat berubah.
        </p>
      )}
      {!month ? (
        <p>Pilih bulan.</p>
      ) : query.error ? (
        <p role="alert">{query.error.message}</p>
      ) : query.data ? (
        <Results mode={mode} data={query.data} />
      ) : (
        <p role="status">Memuat jurnal…</p>
      )}
    </div>
  );
}
export function AnalysisPage({ mode }: { mode: Mode }) {
  return (
    <Operations title={titles[mode]}>
      {(c) => <Analysis id={c.id} mode={mode} />}
    </Operations>
  );
}
