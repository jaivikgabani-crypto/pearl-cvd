'use client';
// Hand-off of the pieces to print as labels (kept in sessionStorage for the /labels page).
// Label 50 × 30 mm (owner 02-12-2026): QR code with the details (phones / 2D guns) + Code 128 barcode (1D guns) + readable text.
export interface LabelItem { no: string; barcode: string | null; line2?: string; code?: string | null;
  weight?: number | string | null; pcs?: number | null; color?: string | null; run?: string | null; /** machine it last grew on (owner 09-12-2026) */ machine?: string | null; /** the packet it is kept in, PKT-3 (owner 15-12-2026) */ packet?: string | null; length?: number | string | null; width?: number | string | null; height?: number | string | null }
export function openLabels(items: LabelItem[], router: { push: (u: string) => void }) {
  try { sessionStorage.setItem('pearl-labels', JSON.stringify(items)); } catch { /* storage blocked: nothing to print */ }
  router.push('/labels');
}
export function readLabels(): LabelItem[] {
  try { return JSON.parse(sessionStorage.getItem('pearl-labels') ?? '[]'); } catch { return []; }
}
const f2 = (v: unknown) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v).toFixed(2));
export const dimsText = (it: LabelItem) => (it.length != null || it.width != null || it.height != null ? [it.length, it.width, it.height].map((v) => f2(v) ?? '—').join(' × ') : null);
/** What the QR code holds: PEARL|<barcode>|<piece no>|<ct>|<L×W×H mm>. Scanning it opens the piece (see normalizeScan). */
export function qrPayload(it: LabelItem) {
  const ct = f2(it.weight); const d = dimsText(it);
  return ['PEARL', it.barcode ?? it.no, it.no, ct ? `${ct}ct` : '', d ? `${d.replace(/ × /g, 'x')}mm` : ''].join('|');
}
