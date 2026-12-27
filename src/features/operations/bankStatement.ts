import { unzipSync, strFromU8 } from "fflate";
export type StatementRow = {
  date: string;
  reference: string;
  amount: number;
  description: string;
};
export type Candidate = {
  lineId: string;
  date: string;
  amount: number;
  memo: string;
};
export const template =
  "Tanggal,Referensi,Keterangan,Nominal\r\n2026-01-15,TRX001,Penerimaan,150000\r\n2026-01-16,TRX002,Biaya,-2500";
export function parseCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    quoted = false;
  const sep = text.split(/\r?\n/)[0].includes(";") ? ";" : ",";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (ch === sep || ch === "\n" || ch === "\r")) {
      row.push(cell);
      cell = "";
      if (ch !== sep) {
        rows.push(row);
        row = [];
        if (ch === "\r" && text[i + 1] === "\n") i++;
      }
    } else cell += ch;
  }
  if (quoted) throw Error("Tanda kutip CSV tidak lengkap");
  rows.push([...row, cell]);
  return rows;
}
export function readSheet(bytes: Uint8Array) {
  let size = 0;
  const files = unzipSync(bytes, {
    filter: (f) => {
      if (
        !["xl/sharedStrings.xml", "xl/worksheets/sheet1.xml"].includes(f.name)
      )
        return false;
      size += f.originalSize;
      if (size > 8000000) throw Error("Lembar terlalu besar");
      return true;
    },
  });
  function elements(file: string, tag: string) {
    const xml = strFromU8(files[file]);
    if (/<!DOCTYPE/i.test(xml)) throw Error("XML tidak didukung");
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    if (doc.querySelector("parsererror"))
      throw Error("Berkas Excel tidak valid");
    return Array.from(doc.getElementsByTagNameNS("*", tag));
  }
  const strings = files["xl/sharedStrings.xml"]
    ? elements("xl/sharedStrings.xml", "si").map((e) => e.textContent ?? "")
    : [];
  if (!files["xl/worksheets/sheet1.xml"])
    throw Error("Lembar pertama Excel tidak ditemukan");
  return elements("xl/worksheets/sheet1.xml", "row").map((r) => {
    const cells: string[] = [];
    for (const c of Array.from(r.getElementsByTagNameNS("*", "c"))) {
      const col = c.getAttribute("r")?.match(/^[A-Z]+/)?.[0];
      const index = col
        ? [...col].reduce((n, ch) => 26 * n + ch.charCodeAt(0) - 64, 0) - 1
        : cells.length;
      if (index > 100) throw Error("Terlalu banyak kolom");
      if (c.getElementsByTagNameNS("*", "f").length)
        throw Error("Gunakan nilai tetap, tanpa rumus Excel");
      const value = c.textContent ?? "";
      cells[index] =
        c.getAttribute("t") === "s" ? (strings[Number(value)] ?? "") : value;
    }
    return cells;
  });
}
export function normalize(raw: string[][]): StatementRow[] {
  const [header, ...rows] = raw.filter((r) => r.some((v) => v?.trim()));
  if (!rows.length || rows.length > 5000)
    throw Error("Gunakan 1–5.000 baris mutasi");
  const columns = header.map((v) => v.trim().toLowerCase());
  const indices = ["tanggal", "referensi", "keterangan", "nominal"].map((k) =>
    columns.indexOf(k),
  );
  if (indices.includes(-1)) throw Error("Kolom tidak sesuai contoh");
  const keys = new Set<string>();
  return rows.map((row, i) => {
    let [date, reference, description, value] = indices.map(
      (j) => row[j]?.trim() ?? "",
    );
    if (/^\d{5}$/.test(date))
      date = new Date((Number(date) - 25569) * 86400000)
        .toISOString()
        .slice(0, 10);
    const amount = Number(value);
    const key = date + "|" + reference;
    if (
      !/^\d{4}-\d\d-\d\d$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date ||
      !reference ||
      reference.length > 200 ||
      !description ||
      description.length > 300 ||
      !/^[-+]?\d+$/.test(value) ||
      !amount ||
      Math.abs(amount) > 2147483647
    )
      throw Error(
        "Periksa tanggal, referensi, keterangan dan nominal pada baris " +
          (i + 2),
      );
    if (keys.has(key)) throw Error("Referensi ganda pada baris " + (i + 2));
    keys.add(key);
    return { date, reference, description, amount };
  });
}
export function candidates(row: StatementRow, lines: Candidate[]) {
  const days = (line: Candidate) =>
    Math.abs(Date.parse(row.date) - Date.parse(line.date)) / 86400000;
  return lines
    .filter((l) => l.amount === row.amount && days(l) <= 7)
    .sort((a, b) => days(a) - days(b));
}
