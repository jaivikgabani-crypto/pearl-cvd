// Excel templates and Excel/CSV import (owner 20-12-2026: "Download Template (.xlsx)" beside every Excel import).
// One column list (TemplateCol[]) is the template's headers AND the importer's header match, so the two can't drift apart.
// No npm package: an .xlsx is a zip of XML (src/lib/zip.ts).
import { makeZip, readZip } from './zip';

export interface TemplateCol {
  key: string; header: string; required?: boolean; note: string;
  aliases?: string[];          // other headers the importer accepts (old CSV templates, short names)
  list?: string[];             // Excel drop-down (data validation)
  width?: number;
}
export interface Template { file: string; sheet: string; title: string; cols: TemplateCol[]; examples: (string | number | null)[][]; rows?: (string | number | null)[][]; notes?: string[] }

/** The note column: not imported; rows whose note starts with EXAMPLE are skipped, so the samples can stay in the file. */
export const NOTE_COL: TemplateCol = { key: '_note', header: 'Note (not imported)', note: 'Free text for you. Ignored by the app. Rows whose note starts with EXAMPLE are skipped.', width: 34 };
export const EXAMPLE = 'EXAMPLE row: overwrite or delete';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&amp;/g, '&');
export const colName = (i: number) => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
const colIndex = (ref: string) => { let n = 0; for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

type Cell = string | number | null | undefined;
interface Sheet { name: string; rows: Cell[][]; widths?: number[]; styles?: number[]; lists?: { col: number; values: string[] }[]; freeze?: boolean }

// styles: 0 normal · 1 header (bold, grey fill) · 2 example (italic grey) · 3 wrapped text · 4 title (bold, bigger)
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><i/><sz val="11"/><color rgb="FF6B7280"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE5E7EB"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf><xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

function sheetXml(s: Sheet): string {
  const rows = s.rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
    if (v == null || v === '') return '';
    const ref = `${colName(ci)}${ri + 1}`; const st = s.styles?.[ri] ? ` s="${s.styles[ri]}"` : '';
    return typeof v === 'number' ? `<c r="${ref}"${st}><v>${v}</v></c>` : `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  }).join('')}</row>`).join('');
  const cols = s.widths?.length ? `<cols>${s.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
  const pane = s.freeze ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '';
  const dv = s.lists?.length ? `<dataValidations count="${s.lists.length}">${s.lists.map((l) => `<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="${colName(l.col)}2:${colName(l.col)}1000"><formula1>"${esc(l.values.join(','))}"</formula1></dataValidation>`).join('')}</dataValidations>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${pane}${cols}<sheetData>${rows}</sheetData>${dv}</worksheet>`;
}

export function writeXlsx(sheets: Sheet[]): Uint8Array {
  const ns = 'http://schemas.openxmlformats.org';
  return makeZip([
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${ns}/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${ns}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: STYLES },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s) })),
  ]);
}

/** The template workbook: data sheet (headers + EXAMPLE rows) and an Instructions sheet (required / optional, format, example). */
export function templateXlsx(t: Template): Uint8Array {
  const cols = [...t.cols, NOTE_COL];
  const data: Sheet = { name: t.sheet, freeze: true, rows: [cols.map((c) => c.header), ...t.examples.map((r) => [...r, EXAMPLE]), ...(t.rows ?? [])],
    styles: [1, ...t.examples.map(() => 2)], widths: cols.map((c) => c.width ?? Math.max(12, c.header.length + 2)),
    lists: cols.flatMap((c, i) => (c.list ? [{ col: i, values: c.list }] : [])) };
  const help: Sheet = { name: 'Instructions', widths: [24, 12, 70, 18], styles: [4, 0, 1, ...cols.map(() => 3)],
    rows: [[t.title], [], ['Column', 'Required?', 'What to type', 'Example'],
      ...cols.map((c, i) => [c.header, c.key === '_note' ? 'Ignored' : c.required ? 'Required' : 'Optional', c.note + (c.list ? ` Choose: ${c.list.join(' / ')}.` : ''), t.examples[0]?.[i] ?? ''])] };
  const notes = [...(t.notes ?? []), `Keep the header row exactly as it is (row 1 of "${t.sheet}"). Column order does not matter.`,
    'Grey italic rows are examples: they are skipped while their note says EXAMPLE. Overwrite them or delete them.',
    'Decimals with a dot (1.46). Dates as DD-MMM-YYYY (20-Dec-2026).', 'Save as .xlsx (or .csv) and pick the file with "Upload Excel" in the app.'];
  help.rows.push([], ...notes.map((n) => [n])); help.styles!.push(0, ...notes.map(() => 0));
  return writeXlsx([data, help]);
}

/** Start a download of a template in the browser. */
export function downloadTemplate(t: Template) {
  const blob = new Blob([templateXlsx(t) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = t.file;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// ───── reading ─────
function parseCsv(text: string): string[][] {
  const sep = text.split(/\r?\n/, 1)[0].includes('\t') ? '\t' : text.split(/\r?\n/, 1)[0].includes(';') ? ';' : ',';
  const out: string[][] = []; let row: string[] = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true; else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); out.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out;
}

const tText = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unesc(m[1])).join('');

/** Rows of the first data sheet of an .xlsx (a sheet called Instructions is skipped). Every cell as text. */
export async function readXlsxRows(buf: ArrayBuffer | Uint8Array): Promise<string[][]> {
  const files = new Map((await readZip(buf, 60 * 1024 * 1024)).map((f) => [f.name.replace(/^\//, ''), new TextDecoder().decode(f.data)]));
  const wb = files.get('xl/workbook.xml') ?? ''; const rels = files.get('xl/_rels/workbook.xml.rels') ?? '';
  const target = (id: string) => rels.match(new RegExp(`<Relationship[^>]*Id="${id}"[^>]*Target="([^"]+)"`))?.[1] ?? rels.match(new RegExp(`<Relationship[^>]*Target="([^"]+)"[^>]*Id="${id}"`))?.[1];
  const sheets = [...wb.matchAll(/<sheet\b[^>]*>/g)].map((m) => ({ name: unesc(m[0].match(/name="([^"]*)"/)?.[1] ?? ''), id: m[0].match(/r:id="([^"]+)"/)?.[1] ?? '' }));
  const pick = sheets.find((s) => !/^instructions$/i.test(s.name)) ?? sheets[0];
  const t = pick ? target(pick.id) : undefined;
  const xml = (t && files.get(t.startsWith('/') ? t.slice(1) : `xl/${t.replace(/^\.\//, '')}`)) || files.get('xl/worksheets/sheet1.xml') || '';
  const shared = [...(files.get('xl/sharedStrings.xml') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => tText(m[1]));
  const rows: string[][] = [];
  for (const rm of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const r: string[] = []; let next = 0;
    for (const cm of (rm[1] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1]; const body = cm[2] ?? ''; const ref = attrs.match(/r="([A-Z]+\d+)"/)?.[1]; const ty = attrs.match(/t="(\w+)"/)?.[1];
      const ci = ref ? colIndex(ref) : next; next = ci + 1;
      if (ci >= 16_384) continue;   // Excel's last column: a made-up reference must not fill the memory
      const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      const val = ty === 's' ? shared[Number(v)] ?? '' : ty === 'inlineStr' ? tText(body) : ty === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : unesc(v ?? '');
      while (r.length < ci) r.push(''); r[ci] = val;
    }
    rows.push(r);
  }
  return rows;
}

/** An Excel / CSV file picked by the user → rows of text. */
export async function readTableFile(file: File): Promise<string[][]> {
  if (/\.(csv|tsv|txt)$/i.test(file.name) || file.type.startsWith('text/')) return parseCsv(await file.text());
  return readXlsxRows(await file.arrayBuffer());
}

const norm = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9#]/g, '');

/** Rows → records keyed by column key, matched by header (any order; brackets like "(mm)" and spacing ignored).
 *  EXAMPLE rows and empty rows are skipped. missing = required headers not found. */
export function rowsByHeader(rows: string[][], cols: TemplateCol[]): { records: (Record<string, string> & { _row: string })[]; missing: string[] } {
  const want = (h: string) => cols.find((c) => [c.header, ...(c.aliases ?? [])].some((a) => norm(a) === norm(h)));
  const hi = rows.findIndex((r) => r.some((h) => want(String(h ?? ''))?.required));
  if (hi < 0) return { records: [], missing: cols.filter((c) => c.required).map((c) => c.header) };
  const map = rows[hi].map((h) => want(String(h ?? ''))?.key ?? (norm(String(h ?? '')) === norm(NOTE_COL.header) ? '_note' : null));
  const missing = cols.filter((c) => c.required && !map.includes(c.key)).map((c) => c.header);
  const records: (Record<string, string> & { _row: string })[] = [];
  rows.slice(hi + 1).forEach((r, i) => {
    const rec: Record<string, string> = {}; map.forEach((k, j) => { if (k) rec[k] = String(r[j] ?? '').trim(); });
    if (/^example/i.test(rec._note ?? '')) return;
    if (!cols.some((c) => rec[c.key])) return;
    records.push({ ...rec, _row: String(hi + i + 2) });
  });
  return { records, missing };
}

const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** 20-Dec-2026 / 20-12-2026 / 2026-12-20 / an Excel date number → 2026-12-20; anything else → null. */
export function parseSheetDate(v: string): string | null {
  const t = v.trim(); let y: number, m: number, d: number;
  let x = t.match(/^(\d{1,2})[-/ .]([A-Za-z]{3})[A-Za-z]*[-/ .](\d{4})$/);
  if (x) { d = +x[1]; m = MON.indexOf(x[2].toLowerCase()) + 1; y = +x[3]; }
  else if ((x = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) { y = +x[1]; m = +x[2]; d = +x[3]; }
  else if ((x = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) { d = +x[1]; m = +x[2]; y = +x[3]; }
  else if (/^\d{5}(\.\d+)?$/.test(t)) { const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(t)) * 86_400_000); y = dt.getUTCFullYear(); m = dt.getUTCMonth() + 1; d = dt.getUTCDate(); }
  else return null;
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
/** 2026-12-20 → 20-Dec-2026 (the template's date format). */
export const sheetDate = (iso: string) => { const [y, m, d] = iso.split('-'); return `${d}-${MON[Number(m) - 1].replace(/^./, (c) => c.toUpperCase())}-${y}`; };
/** "10x10", "10/10", "10 × 10", "10" → [10, 10]; else null. */
export function parseSizeGroup(v: string): [number, number] | null {
  const m = v.trim().match(/^(\d{1,2})\s*(?:[x×*/]\s*(\d{1,2}))?(?:\s*mm)?$/i);
  return m ? [Number(m[1]), Number(m[2] ?? m[1])] : null;
}
