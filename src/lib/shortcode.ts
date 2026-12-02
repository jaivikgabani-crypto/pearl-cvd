// Short piece codes (S3684 / B3462 / C527): everyday names derived from the barcode (or CH number). Same rule as the database.
export function shortCode(type: 'seed' | 'block' | 'chocolate', barcode: string | null | undefined, no?: string | null): string | null {
  if (type === 'chocolate') { const m = no?.match(/^CH_(\d+)$/); return m ? `C${m[1]}` : null; }
  if (!barcode || barcode.length < 2) return null;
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
export function normalizeScan(raw: string): string {
  const t = raw.trim(); const m = t.match(/^PEARL[^A-Za-z0-9]+([A-Za-z0-9_-]+)/i);
  return m ? m[1] : t;
}
