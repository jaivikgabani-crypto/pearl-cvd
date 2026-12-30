// One card per block (PR #180, owner 29-12-2026): every height box of a block in the order it is measured (block, seed, slices). Real heights differ from
// piece to piece, so nothing is copied from one card to another (owner 30-12-2026). The draft (LotForm) and the payload are laserLot's, unchanged.
import type { LaserJob } from './laser';
import { beforeText, converted, type LotPiece, type LotRow, seedOff, slicesOf, slicing } from './laserLot';

type Job = Pick<LaserJob, 'processes'> & { slices_per?: number | null };
/** 'b' / 'a' = the block before and after, 'sb' / 'sa' = its mother seed, '0b' / '0a' … = a slice */
export type At = 'b' | 'a' | 'sb' | 'sa' | `${number}b` | `${number}a`;
export interface Slot { at: At; /** what the box shows */ shown: string }

/** the height boxes of one card, in page order; none for a held piece */
export function slotsOf(job: Job, p: LotPiece, r: LotRow): Slot[] {
  if (r.hold) return [];
  const slot = (at: At, shown = ''): Slot => ({ at, shown });
  return [slot('b', beforeText(job, p, r)), ...(converted(job, p, r) ? [] : [slot('a', r.a)]),
    ...(seedOff(job, p, r) ? [slot('sb', r.seed?.b), slot('sa', r.seed?.a)] : []),
    ...(slicing(job, p, r) ? slicesOf(job, r).flatMap((s, k) => [slot(`${k}b`, s.b), slot(`${k}a`, s.a)]) : [])];
}
/** the row with one box written */
export function putAt(job: Job, r: LotRow, at: At, v: string): LotRow {
  if (at === 'b' || at === 'a') return { ...r, [at]: v };
  if (at === 'sb' || at === 'sa') return { ...r, seed: { ...r.seed, [at[1]]: v } };
  const k = Number(at.slice(0, -1)); return { ...r, slices: slicesOf(job, r).map((s, x) => (x === k ? { ...s, [at.slice(-1)]: v } : s)) };
}
/** every box of the card is filled; a held piece needs only its own ct */
export const cardDone = (job: Job, p: LotPiece, r: LotRow) => (r.hold ? !!r.w?.trim() : slotsOf(job, p, r).every((s) => !!s.shown.trim()));
