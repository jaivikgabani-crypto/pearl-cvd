// Polish "Enter work & send to Lab" (owner 23-12-2026, 0159): what the polish operator fills in per piece, the checks before the PIN and what is
// saved (kind polish.send / polish.resend). The server checks the same again (polish_send); here the person is told at once, in plain words.
import type { PolishItem } from './handover';
import { parseUm, umText, unitMistake } from './laserLot';
import type { PolishJob, PolishPiece } from './polish';

/** as typed, by piece number; heights in µm (0179: they were mm) */
export interface PolishWork { pre: Record<string, string>; after: Record<string, string>; dia: Record<string, string>; held: Record<number, string>; /** a held piece leaves the group: its own ct (0184) */ heldCt?: Record<string, string> }
const ct = (v: string | undefined) => (v && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
/** never turned into µm by itself: 3.24 in this table is a mistake to point out */
const um = (v: string | undefined) => parseUm(v, true); const mm = (v: number | null) => (v == null ? null : v / 1000);

/** Initial H of a piece in µm: what polish measured, else the height the laser sent it with */
export const initialH = (w: Pick<PolishWork, 'pre'>, x: Pick<PolishPiece, 'cell_no' | 'before'>) => w.pre[String(x.cell_no)] ?? umText(x.before);
const nos = (l: PolishPiece[]) => l.map((x) => x.cell_no).join(', ');
/** the height typed before polish is more than 5% away from what the laser measured: said, never a stop */
export const PRE_OFF = 0.05;
export const preOff = (w: Pick<PolishWork, 'pre'>, x: Pick<PolishPiece, 'cell_no' | 'before'>) => { const v = um(initialH(w, x)), was = Number(x.before) * 1000; return !!v && was > 0 && !unitMistake(v, was) && Math.abs(v - was) > was * PRE_OFF + 0.5; };

/** the first thing still missing or wrong, or null */
export function sendProblem(pieces: PolishPiece[], w: PolishWork, total: string, photos: number): string | null {
  const go = pieces.filter((x) => !w.held[x.cell_no]);
  const noPre = go.filter((x) => !um(initialH(w, x))); if (noPre.length) return `Enter the height before polish of piece ${nos(noPre)}.`;
  const badPre = go.find((x) => unitMistake(um(initialH(w, x)), Number(x.before) * 1000)); if (badPre) return `Piece ${badPre.cell_no}: ${initialH(w, badPre)} µm before polish cannot be right. Type µm, like 3240.`;
  const noAfter = go.filter((x) => !um(w.after[x.cell_no])); if (noAfter.length) return `Enter the height after polish for piece ${nos(noAfter)}, or hold it.`;
  const badAfter = go.find((x) => unitMistake(um(w.after[x.cell_no]), um(initialH(w, x)))); if (badAfter) return `Piece ${badAfter.cell_no}: ${w.after[badAfter.cell_no]} µm after polish cannot be right. Type µm, like 3240.`;
  // polish only takes material off (owner 07-12-2026)
  const up = go.filter((x) => um(w.after[x.cell_no])! > um(initialH(w, x))!); if (up.length) return `Piece ${nos(up)}: height after polish is more than before. Polish cannot add height: measure again.`;
  if (!ct(total)) return 'Enter the total ct of all pieces together.';
  const kept = pieces.filter((x) => w.held[x.cell_no]); const light = kept.filter((x) => !ct(w.heldCt?.[x.cell_no])); if (light.length) return `Weigh held piece ${nos(light)} on its own and enter its ct.`;
  if (go.length && kept.reduce((n, x) => n + ct(w.heldCt?.[x.cell_no])!, 0) >= ct(total)!) return 'The held pieces cannot weigh as much as all pieces together: check the ct.';
  if (!photos) return 'Take the group photo: every piece clearly in it.';
  return null;
}
/** saved in mm. `op`: only the polish operator's own entry carries Dia # */
export const sendRows = (pieces: PolishPiece[], w: PolishWork, op: boolean) => pieces.map((x) => (w.held[x.cell_no] ? { cell_no: x.cell_no, hold: true, reason: w.held[x.cell_no], before: mm(um(initialH(w, x))), weight: ct(w.heldCt?.[x.cell_no]) }
  : { cell_no: x.cell_no, before: mm(um(initialH(w, x))), after: mm(um(w.after[x.cell_no])), ...(op ? { dia_no: w.dia[x.cell_no]?.trim() || null } : {}) }));
/** by Dia #, the pieces without one last */
export const byDie = <T extends { cell_no: number }>(pieces: T[], dia: Record<string, string>) => { const d = (x: T) => (dia[x.cell_no] ?? '').trim();
  return [...pieces].sort((a, b) => Number(!d(a)) - Number(!d(b)) || d(a).localeCompare(d(b), 'en', { numeric: true }) || a.cell_no - b.cell_no); };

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

/** a turned-back lot: only what was changed is sent (typed in µm, saved in mm) */
export type PolishFix = { before?: string; after?: string; dia?: string };
export function polishFixes(items: PolishItem[], fix: Record<string, PolishFix>, op: boolean) {
  return items.flatMap((x) => {
    const f = fix[x.id] ?? {}; const d: { before?: number; after?: number; dia_no?: string | null } = {};
    if (um(f.before) && f.before!.trim() !== umText(x.before)) d.before = mm(um(f.before))!; if (um(f.after) && f.after!.trim() !== umText(x.after)) d.after = mm(um(f.after))!;
    if (op && f.dia !== undefined && f.dia.trim() !== (x.dia_no ?? '')) d.dia_no = f.dia.trim() || null;
    return Object.keys(d).length ? [{ id: x.id, ...d }] : [];
  });
}
/** heights only of the job's pieces, for the read-only page */
export const jobHeights = (j: Pick<PolishJob, 'pieces'>) => lotHeights(j.pieces.map((x) => ({ before: x.pre ?? x.before, after: x.after, held: x.held })));
