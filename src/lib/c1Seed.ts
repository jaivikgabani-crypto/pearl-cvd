// The seed height the batch started cycle 1 with (mm), for the Result form: what Seed Remove / facing has to take off.
// Never a guess: a block that was already grown before this batch's cycle 1 is not a seed, then nothing is shown.
import type { Cell } from './floor';

export interface C1Seed { mm: number; lo: number; hi: number }
const of = (v: number[]): C1Seed | null => (v.length ? { mm: v.reduce((a, b) => a + b, 0) / v.length, lo: Math.min(...v), hi: Math.max(...v) } : null);

/** cycle 1 is running: the start heights in hand are the seed heights, when every piece on the holder is a seed */
export function c1FromRunning(cells: Cell[], startHeights: Record<string, number | null> | null | undefined): C1Seed | null {
  if (!cells.length || cells.some((c) => c.piece_type !== 'seed')) return null;
  return of(cells.map((c) => Number(startHeights?.[String(c.cell_no)] ?? c.start_height)).filter((x) => Number.isFinite(x) && x > 0));
}

/** later cycles: cycle 1 from the batch's history (batch_timeline: linked batches and sheet cycles too) */
export function c1FromStory(cycles: { no: number; start: string | null; h_in: number | null }[]): { h: C1Seed; start: string } | null {
  const first = cycles.filter((c) => Number(c.no) === 1 && c.start && Number(c.h_in) > 0).sort((a, b) => Date.parse(a.start!) - Date.parse(b.start!))[0];
  return first ? { h: of([Number(first.h_in)])!, start: first.start! } : null;
}

/** "0.30 mm · 300 µm"; a range when the seeds differ */
export function c1Text(h: C1Seed): string {
  const mm = h.mm.toFixed(2); const range = h.hi.toFixed(2) !== h.lo.toFixed(2);
  return `${mm} mm · ${Math.round(Number(mm) * 1000)} µm${range ? ` (${h.lo.toFixed(2)}–${h.hi.toFixed(2)})` : ''}`;
}
