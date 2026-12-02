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
/** Carat search (owner 02-12-2026): "6.9" → 6.900–6.999 ct, "6.94" or "6.94 ct" → 6.940–6.949 ct. Same rule as the server's weight_match. */
export function weightMatch(q: string, w: number | string | null | undefined): boolean {
  const t = q.trim().toLowerCase().replace(/\s*ct$/, '');
  return /^\d+\.\d*$/.test(t) && w != null && w !== '' && Number(w).toFixed(3).startsWith(t);
}
