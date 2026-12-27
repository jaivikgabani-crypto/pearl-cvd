'use client';
// Hand-off of the pieces to print as labels (kept in sessionStorage for the /labels page).
// Label 50 × 30 mm (owner 02-12-2026): QR code with the details (phones / 2D guns) + Code 128 barcode (1D guns) + readable text.
import { leadMachine, parseRunCode } from './peCode';
import { qrText } from './shortcode';
export interface LabelItem { no: string; barcode: string | null; line2?: string; code?: string | null;
  weight?: number | string | null; pcs?: number | null; color?: string | null; run?: string | null; /** machine it last grew on (owner 09-12-2026) */ machine?: string | null; /** the packet it is kept in, PKT-3 (owner 15-12-2026) */ packet?: string | null; /** REJECT / OK: its own while on hold (0164), else its packet's */ tag?: string | null; length?: number | string | null; width?: number | string | null; height?: number | string | null }
export function openLabels(items: LabelItem[], router: { push: (u: string) => void }) {
  try { sessionStorage.setItem('pearl-labels', JSON.stringify(items)); } catch { /* storage blocked: nothing to print */ }
  router.push('/labels');
}
export function readLabels(): LabelItem[] {
  try { return JSON.parse(sessionStorage.getItem('pearl-labels') ?? '[]'); } catch { return []; }
}
const f2 = (v: unknown) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v).toFixed(2));
export const dimsText = (it: LabelItem) => (it.length != null || it.width != null || it.height != null ? [it.length, it.width, it.height].map((v) => f2(v) ?? '—').join(' × ') : null);
/** What the QR on a piece holds (owner 27-12-2026): its short code only, S3684 / B3462, else its barcode or number. Fewer, larger modules: a thermal printer and a gun
 *  read them at full speed. The long ones printed before (PEARL|barcode|no|ct|size) keep working (normalizeScan, parseLabel) */
export const qrPayload = (it: LabelItem) => qrText(/^CH_\d+$/i.test(it.no) ? it.no : it.code || it.barcode || it.no);

// ── Packet slip after the Result (owner 21-12-2026): the physical slip that travels with a chocolate to the laser ──
/** the planned laser processes (cycles.laser_plan, 0142); the same words as Laser → Issue so they pre-tick there */
export const LASER_PLAN = ['Separate', 'Side DLC', 'Same Ht Facing', 'Seed Remove'] as const;
export type LaserPlan = (typeof LASER_PLAN)[number];
/** short words for the 62 mm tape */
export const LASER_PLAN_SHORT: Record<LaserPlan, string> = { Separate: 'SEP', 'Side DLC': 'DLC', 'Same Ht Facing': 'SHF', 'Seed Remove': 'SR' };
/** who may set it: an operator, a shift incharge (supervisor) or an admin; never the owner, laser or polish */
export const mayPlanLaser = (role: string | null | undefined, owner = false) => !owner && ['operator', 'supervisor', 'admin'].includes(role ?? '');
/** "DEC03-26" + machine PE10 → "CH PE10-DEC03": the short name in plain letters (file names, the search in the pickers) */
export function packetQr(machine: string | null | undefined, run: string | null | undefined): string {
  return `CH ${[leadMachine(machine, run), parseRunCode(run).key].filter(Boolean).join('-')}`;
}
/** the QR on a slip: the lot's own number, CH_1111 (the batch no. for a lot of separate pieces), else its short name. Every slip printed before keeps working, also
 *  "CH PE25-OCT01-26 C5 CH-1111" and "CH · PE10-DEC03-26 · C2": readScan() reads them all */
export const slipQr = (machine: string | null | undefined, run: string | null | undefined, no?: string | null): string => (no ? qrText(no) : packetQr(machine, run));
/** DD/MM/YY in factory time */
export const slipDate = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: '2-digit' }).formatToParts(new Date(iso));
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return `${g('day')}/${g('month')}/${g('year')}`;
};

// ── Cycle start label (owner 21-12-2026): pasted on the paper Main Sheet header ──
/** the QR on a start label: "PE23 P1120" = the machine and the batch it was printed for, so scanning the sheet in Start cycle picks exactly that batch (labelBatch), whichever
 *  machine it last ran on. In Scan it opens the machine. The links printed before (/scan?c=PE23&batch=P1120) keep working */
export const startQr = (machine: string, batchNo?: string | null) => qrText([machine, batchNo].filter(Boolean).join(' '));
/** "21/12/26 · 01:30 AM" in factory time */
export function startWhen(iso: string | null | undefined): string {
  if (!iso) return '—';
  const t = new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }).toUpperCase();
  return `${slipDate(iso)} · ${t}`;
}
/** compact moly line, top moly first: "4MM Flat 80Ø" (more molies joined with " + "); falls back to the typed stacking */
export function molyLine(ms: { kind: string | null; diameter: number | null; thickness: number | null }[] | null | undefined, stacking?: string | null): string | null {
  const one = (m: { kind: string | null; diameter: number | null; thickness: number | null }) => {
    const k = (m.kind ?? '').toLowerCase().startsWith('f') ? 'Flat' : m.kind ? m.kind[0].toUpperCase() + m.kind.slice(1).toLowerCase() : '';
    return [m.thickness != null ? `${Number(m.thickness)}MM` : null, k || null, m.diameter != null ? `${Number(m.diameter)}Ø` : null].filter(Boolean).join(' ');
  };
  const t = (ms ?? []).map(one).filter(Boolean).join(' + ');
  return t || stacking?.trim() || null;
}
