import { zipSync } from 'fflate';

const strToU8 = (value: string) => new Uint8Array(new TextEncoder().encode(value));

export type Table = (string | number)[][];
export function csv(rows: Table) {
  return '\uFEFF' + rows.map(row => row.map(v => {
    if (typeof v === 'number') return String(v);
    const safe = /^[\s]*[=+@-]/.test(v) ? "'" + v : v;
    return '"' + safe.replace(/"/g, '""') + '"';
  }).join(',')).join('\r\n');
}

const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// A single worksheet with inline strings keeps journal text separate from formulas.
export function xlsx(rows: Table) {
  const ns = 'http://schemas.openxmlformats.org';
  const sheet = ns + '/spreadsheetml/2006/main';
  const rel = ns + '/officeDocument/2006/relationships';
  const relationship = (type: string, target: string) => strToU8(
    `<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${type}" Target="${target}"/></Relationships>`);
  const cells = rows.map(row => '<row>' + row.map(v => typeof v === 'number' && Number.isFinite(v)
    ? `<c><v>${v}</v></c>`
    : `<c t="inlineStr"><is><t xml:space="preserve">${xml(String(v))}</t></is></c>`).join('') + '</row>').join('');
  return zipSync({
    '[Content_Types].xml': strToU8(`<Types xmlns="${ns}/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
    </Types>`),
    '_rels/.rels': relationship('officeDocument', 'xl/workbook.xml'),
    'xl/workbook.xml': strToU8(`<workbook xmlns="${sheet}" xmlns:r="${rel}"><sheets><sheet name="Laporan" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': relationship('worksheet', 'worksheets/sheet1.xml'),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet xmlns="${sheet}"><cols><col min="1" max="1" width="58" customWidth="1"/><col min="2" max="8" width="29" customWidth="1"/></cols><sheetData>${cells}</sheetData></worksheet>`),
  });
}

export async function exportTable(rows: Table, filename: string, format: 'PDF' | 'Excel' | 'CSV') {
  if (format === 'PDF') {
    const {jsPDF} = await import('jspdf');
    const doc = new jsPDF('l');
    doc.setFontSize(9);
    let y = 14;
    for (const row of rows) {
      const width = 168 / Math.max(1, row.length - 1);
      const parts: string[][] = row.map((v,i) => doc.splitTextToSize(
        typeof v === 'number' ? v.toLocaleString('id-ID') : v, row.length === 1 ? 270 : i ? width - 3 : 97));
      const height = Math.max(1, ...parts.map(p => p.length));
      for (let j = 0; j < height; j++) {
        if (y > 198) { doc.addPage(); y = 14; }
        parts.forEach((p,i) => {
          if (p[j]) doc.text(p[j], i ? 110 + width*i : 10, y, {align: i ? 'right' : 'left'});
        });
        y += 4;
      }
      y += 2;
    }
    doc.save(filename + '.pdf');
    return;
  }
  const excel = format === 'Excel';
  const file = excel ? new Blob([new Uint8Array(xlsx(rows))], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
    : new Blob([csv(rows)], {type: 'text/csv;charset=utf-8'});
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = filename + (excel ? '.xlsx' : '.csv');
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
