// One card per block (PR #180, owner 29-12-2026): every height box of a block in the order it is measured (block, seed, slices), and the quick fills
// between them. A fill only ever writes an EMPTY box, and only copies what a person typed: a height known from the floor or a target is never copied.
// The draft (LotForm) and the payload are laserLot's, unchanged.
import type { LaserJob } from './laser';
import { beforeText, converted, type LotPiece, type LotRow, parseUm, seedOff, slicesOf, slicing, unitMistake } from './laserLot';

type Job = Pick<LaserJob, 'processes'> & { slices_per?: number | null };
/** 'b' / 'a' = the block before and after, 'sb' / 'sa' = its mother seed, '0b' / '0a' … = a slice */
export type At = 'b' | 'a' | 'sb' | 'sa' | `${number}b` | `${number}a`;
export interface Slot { at: At; /** what the box shows */ shown: string; /** what a person typed here */ typed: string }

/** the height boxes of one card, in page order; none for a held piece */
export function slotsOf(job: Job, p: LotPiece, r: LotRow): Slot[] {
  if (r.hold) return [];
  const slot = (at: At, typed: string | undefined, shown = typed ?? ''): Slot => ({ at, shown, typed: typed ?? '' });
  return [slot('b', r.b, beforeText(job, p, r)), ...(converted(job, p, r) ? [] : [slot('a', r.a)]),
    ...(seedOff(job, p, r) ? [slot('sb', r.seed?.b), slot('sa', r.seed?.a)] : []),
    ...(slicing(job, p, r) ? slicesOf(job, r).flatMap((s, k) => [slot(`${k}b`, s.b), slot(`${k}a`, s.a)]) : [])];
}
/** the row with one box written */
export function putAt(job: Job, r: LotRow, at: At, v: string): LotRow {
  if (at === 'b' || at === 'a') return { ...r, [at]: v };
  if (at === 'sb' || at === 'sa') return { ...r, seed: { ...r.seed, [at[1]]: v } };
  const k = Number(at.slice(0, -1)); return { ...r, slices: slicesOf(job, r).map((s, x) => (x === k ? { ...s, [at.slice(-1)]: v } : s)) };
}
/** `to` with its empty boxes filled from what was typed on `from`, box for box; null when there is nothing to fill */
export function copyTyped(job: Job, from: { p: LotPiece; r: LotRow }, to: { p: LotPiece; r: LotRow }): LotRow | null {
  const typed = new Map(slotsOf(job, from.p, from.r).filter((s) => parseUm(s.typed)).map((s) => [s.at, s.typed]));
  let out: LotRow | null = null;
  for (const s of slotsOf(job, to.p, to.r)) { const v = typed.get(s.at); if (v && !s.shown.trim()) out = putAt(job, out ?? to.r, s.at, v); }
  return out;
}
/** every box of the card is filled; a held piece needs only its own ct */
export const cardDone = (job: Job, p: LotPiece, r: LotRow) => (r.hold ? !!r.w?.trim() : slotsOf(job, p, r).every((s) => !!s.shown.trim()));

export const RECENT = 4;
/** the heights typed last, newest first; something that cannot be a height is not kept */
export function addRecent(list: string[], v: string): string[] {
  const um = parseUm(v); if (um == null || unitMistake(um)) return list;
  return [String(um), ...list.filter((x) => x !== String(um))].slice(0, RECENT);
}
