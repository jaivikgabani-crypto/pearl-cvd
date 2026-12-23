// Polish "Enter work & send to Lab" (owner 23-12-2026, 0159): what the polish operator fills in per piece, the checks before the PIN and what is
// saved (kind polish.send / polish.resend). The server checks the same again (polish_send); here the person is told at once, in plain words.
import type { PolishItem } from './handover';
import type { PolishJob, PolishPiece } from './polish';

/** as typed, by piece number */
export interface PolishWork { pre: Record<string, string>; after: Record<string, string>; dia: Record<string, string>; held: Record<number, string> }
const num = (v: string | undefined) => (v && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);

/** Initial H of a piece: what polish measured, else the height the laser sent it with */
export const initialH = (w: Pick<PolishWork, 'pre'>, x: Pick<PolishPiece, 'cell_no' | 'before'>) => w.pre[String(x.cell_no)] ?? (x.before != null ? String(x.before) : '');
const nos = (l: PolishPiece[]) => l.map((x) => x.cell_no).join(', ');

/** the first thing still missing or wrong, or null */
export function sendProblem(pieces: PolishPiece[], w: PolishWork, total: string, photos: number): string | null {
  const go = pieces.filter((x) => !w.held[x.cell_no]);
  const noPre = go.filter((x) => !num(initialH(w, x))); if (noPre.length) return `Enter the Initial H (before polish) of piece ${nos(noPre)}.`;
  const noAfter = go.filter((x) => !num(w.after[x.cell_no])); if (noAfter.length) return `Enter the height after polish for piece ${nos(noAfter)}, or hold it.`;
  // polish only takes material off (owner 07-12-2026)
  const up = go.filter((x) => num(w.after[x.cell_no])! > num(initialH(w, x))!); if (up.length) return `Piece ${nos(up)}: height after polish is more than before. Polish cannot add height: measure again.`;
  if (!num(total)) return 'Enter the total ct of all pieces together.';
  if (!photos) return 'Take the group photo: every piece clearly in it.';
  return null;
}
/** `op`: only the polish operator's own entry carries Dia # */
export const sendRows = (pieces: PolishPiece[], w: PolishWork, op: boolean) => pieces.map((x) => (w.held[x.cell_no] ? { cell_no: x.cell_no, hold: true, reason: w.held[x.cell_no], before: num(initialH(w, x)) }
  : { cell_no: x.cell_no, before: num(initialH(w, x)), after: num(w.after[x.cell_no]), ...(op ? { dia_no: w.dia[x.cell_no]?.trim() || null } : {}) }));

/** more ct than went to polish: said clearly, never a stop (owner 23-12-2026) */
export function ctWarning(total: number | string | null | undefined, weightIn: number | null | undefined): string | null {
  const t = Number(total), i = Number(weightIn);
  return t > 0 && i > 0 && t > i + 0.00005 ? `${t.toFixed(3)} ct is ${(t - i).toFixed(3)} ct more than the ${i.toFixed(3)} ct that went to polish.` : null;
}

/** one height as the lab reads it: the average, and the range when there are several */
export interface HRange { avg: number; min: number; max: number }
export function hRange(v: (number | null | undefined)[]): HRange | null {
  const h = v.map(Number).filter((x) => Number.isFinite(x) && x > 0);
  return h.length ? { avg: h.reduce((a, b) => a + b, 0) / h.length, min: Math.min(...h), max: Math.max(...h) } : null;
}
/** Initial H → height after of the polished pieces (held ones have none) */
export const lotHeights = (items: { before?: number | null; after?: number | null; held?: boolean | null }[]) => {
  const go = items.filter((x) => !x.held); return { before: hRange(go.map((x) => x.before)), after: hRange(go.map((x) => x.after)) };
};

/** a turned-back lot: only what was changed is sent */
export type PolishFix = { before?: string; after?: string; dia?: string };
export function polishFixes(items: PolishItem[], fix: Record<string, PolishFix>, op: boolean) {
  return items.flatMap((x) => {
    const f = fix[x.id] ?? {}; const d: { before?: number; after?: number; dia_no?: string | null } = {};
    if (num(f.before) && num(f.before) !== x.before) d.before = num(f.before)!; if (num(f.after) && num(f.after) !== x.after) d.after = num(f.after)!;
    if (op && f.dia !== undefined && f.dia.trim() !== (x.dia_no ?? '')) d.dia_no = f.dia.trim() || null;
    return Object.keys(d).length ? [{ id: x.id, ...d }] : [];
  });
}
/** heights only of the job's pieces, for the read-only page */
export const jobHeights = (j: Pick<PolishJob, 'pieces'>) => lotHeights(j.pieces.map((x) => ({ before: x.pre ?? x.before, after: x.after, held: x.held })));
