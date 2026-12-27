// Short piece codes (S3684 / B3462 / C527): everyday names derived from the barcode (or CH number). Same rule as the database.
export function shortCode(type: 'seed' | 'block' | 'chocolate', barcode: string | null | undefined, no?: string | null): string | null {
  if (type === 'chocolate') { const m = no?.match(/^CH_(\d+)$/); return m ? `C${m[1]}` : null; }
  if (!barcode || !/^.\d+$/.test(barcode)) return null;   // non-numeric barcode: show the piece number, never "SNaN"
  return `${type === 'seed' ? 'S' : 'B'}${String(Number(barcode.slice(1)))}`;
}
/** S3684 → 1000003684, B3462 → 3000003462, C527 → CH_527; anything else unchanged. */
export function fromShortCode(q: string): string {
  const t = q.trim().toUpperCase(); const m = t.match(/^([SBC])(\d+)$/);
  if (!m) return q.trim();
  return m[1] === 'C' ? `CH_${m[2]}` : `${m[1] === 'S' ? 1 : 3}${m[2].padStart(9, '0')}`;
}
/** A scanned label QR (PEARL|barcode|no|ct|dims) → its barcode; anything else unchanged. Used for camera and gun scans.
 *  Barcode guns on some keyboard layouts type "|" as "~", "¦", "\\" or another sign, so any separator after PEARL is accepted. */
/** a start label since 27-12-2026: "PE23 P1120", the machine and the batch it was printed for */
const START = /^(PE\d{1,3}) ((?:[A-Z]{1,3}\d+\/)?P\d{3,})$/i;
/** a label QR that is a link to this app's /scan?c=<code> (box stock labels, owner 20-12-2026): the code inside it, else the text as it is */
export function unwrapScanUrl(raw: string): string {
  const start = raw.trim().match(START); if (start) return start[1].toUpperCase();   // a start label opens its machine
  const m = raw.trim().match(/^https?:\/\/[^/]+\/scan\/?\?(?:[^#]*&)?c=([^&#]+)/i);
  if (!m) return raw;
  try { return decodeURIComponent(m[1].replace(/\+/g, ' ')); } catch { return raw; }
}

/** the batch a start label names: "PE23 P1120", or the older links …/scan?c=PE23&batch=P1120 or …/machine?code=PE23&batch=P1120 (also without the site name); null when there is none */
export function labelBatch(raw: string | null | undefined): string | null {
  const start = (raw ?? '').trim().match(START); if (start) return start[2].toUpperCase();
  const m = (raw ?? '').trim().match(/^(?:https?:\/\/[^/]+)?\/(?:scan|machine)\/?\?(?:[^#]*&)?batch=([^&#]+)/i);
  if (!m) return null;
  try { return decodeURIComponent(m[1].replace(/\+/g, ' ')).trim() || null; } catch { return null; }
}

export function normalizeScan(raw: string): string {
  const t = unwrapScanUrl(raw).trim(); const m = t.match(/^PEARL[^A-Za-z0-9]+([A-Za-z0-9_-]+)/i);
  return m ? m[1] : splitLabel(t).no ?? cleanScan(t);
}
/** What a USB scanner types for the "·" of the labels printed before 25-12-2026 ("CH Â· PE09-NOV01-26 Â· C3", also À, ú, ┬╖, � or ?, whatever code page
 *  the computer has) → " · " again. Letters, digits and the year's ’ stay. Same rule as pe_clean (0176) in SQL */
export const cleanScan = (raw: string) => raw.replace(/[–—‑−]/g, '-').replace(/\s*[^\x20-\x7E’]+\s*/g, ' · ').replace(/\s+\?+(?:\s+|$)/g, ' · ').replace(/\s+-\s+/g, ' · ').trim();
/** a slip of today: "CH PE25-OCT01-26 C5 CH-1111" (labels.ts slipQr) = the name and the thing's own number. The number decides, the name says it */
export function splitLabel(raw: string): { name: string; no: string | null } {
  const t = cleanScan(raw); const m = t.match(/^((?:CH|PK|B|FIN|SR\d{0,2})\s.*\S)[\s·]+(CH[-_]\d+|PKT-\d+(?:-[A-Z]{1,2})?|[SB]\d{3,}|(?:[A-Z]{1,3}\d+\/)?P\d{3,})$/i);
  return m ? { name: m[1], no: m[2].toUpperCase().replace(/^CH-/, 'CH_') } : { name: t, no: null };
}
/** the text of any QR: 7-bit ASCII only, so every scanner on every keyboard types it back as it was printed */
export const qrText = (s: string) => s.replace(/\s*·\s*/g, ' ').replace(/[–—‑−]/g, '-').replace(/[×✕]/g, 'x').replace(/[‘’]/g, "'").replace(/[^\x20-\x7E]+/g, '');

/** Everything a label QR carries (PEARL|barcode|no|ct|LxWxHmm), so the piece can be shown the instant it is read, before the server answers. */
export function parseLabel(raw: string): { code: string; no?: string; ct?: string; dims?: string } | null {
  const t = raw.trim(); if (!/^PEARL[^A-Za-z0-9]/i.test(t)) return null;
  const sep = t[5]; const [, code, no, ct, dims] = t.split(sep);
  if (!code) return null;
  return { code, no: no || undefined, ct: ct?.replace(/ct$/i, '') || undefined, dims: dims?.replace(/mm$/i, '') || undefined };
}

/** A scanned challan (owner 09-12-2026): its QR "PEARLJOB|laser|<id>|LJ/0001", or its barcode / typed number "LJ/0001"
 *  (also LJ0001, LJ-0001: guns on some keyboard layouts change "/"). Laser LJ, polish PJ, transfer DT, cylinders CY, machine parts for repair RP. */
export type ChallanScan = { kind?: 'laser' | 'polish' | 'transfer' | 'cylinder' | 'repair'; id?: string; no: string };
export function parseChallan(raw: string): ChallanScan | null {
  const t = raw.trim();
  const q = t.match(/^PEARLJOB[^A-Za-z0-9]+(laser|polish|transfer|cylinder|repair)[^A-Za-z0-9]+([0-9a-f-]{36})(?:[^A-Za-z0-9]+(.+))?$/i);
  if (q) return { kind: q[1].toLowerCase() as ChallanScan['kind'], id: q[2].toLowerCase(), no: (q[3] ?? '').toUpperCase() };
  const n = t.match(/^(LJ|PJ|DT|CY|RP)[^A-Za-z0-9]?(\d{1,8})$/i);
  return n ? { no: `${n[1].toUpperCase()}/${n[2]}` } : null;
}
/** where a scanned challan opens: the receive screen while the job is out, else the challan itself */
export function challanHref(kind: NonNullable<ChallanScan['kind']>, id: string, open: boolean) {
  if (open && kind === 'laser') return `/laser?job=${id}`;
  if (open && kind === 'polish') return `/polish?job=${id}`;
  if (open && kind === 'cylinder') return `/cylinders?receive=${id}`;
  if (open && kind === 'repair') return `/maintenance?receive=${id}`;
  return `/challan?type=${kind}&ids=${id}`;
}
