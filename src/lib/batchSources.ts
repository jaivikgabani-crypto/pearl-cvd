// Where the pieces of a new batch come from (owner 24-12-2026): back from polish first, then stock, and what is still on its way.
import type { PieceRow, Pieces } from './floor';
import type { Card } from './flow';
import { bandFits, sizeFits } from './pieceSearch';

export type Pick = { type: 'seed' | 'block'; row: PieceRow };
/** one return from polish with the pieces of it that are free (polish_returns, 0166) */
export interface PolishReturn { job_id: string; job_no: string | null; at: string; batch_no: string | null; machine: string | null; run: string | null; after_cycle: number | null; box: string | null;
  /** sent back but not accepted by the lab yet: the server refuses its pieces until then */ pending?: boolean; pieces: { t: 'seed' | 'block'; id: string }[] }
export interface Group extends PolishReturn { list: Pick[]; ct: number; unweighed: number; heights: Spread | null; /** not the seed size of this batch (±1 mm) */ otherSize: number }

/** in 3 of 4 layouts on the floor the heights are within 0.38 mm (388 batches, 24-12-2026): more than this is worth a look */
export const SPREAD_MM = 0.4;
export interface Spread { min: number; max: number; gap: number; wide: boolean }
export function spread(hs: (number | null | undefined)[]): Spread | null {
  const v = hs.map(Number).filter((x) => x > 0); if (!v.length) return null;
  const min = Math.min(...v), max = Math.max(...v), gap = Math.round((max - min) * 100) / 100; return { min, max, gap, wide: gap > SPREAD_MM };
}
export const spreadText = (s: Spread | null) => (!s ? 'H —' : s.gap === 0 ? `H ${s.min.toFixed(2)} mm` : `H ${s.min.toFixed(2)}–${s.max.toFixed(2)} mm`);
/** the pieces furthest from the middle height: the ones to take out when the heights do not match */
export const oddOnes = <T extends { start_height: number | null }>(cells: T[]): T[] => {
  const v = cells.map((c) => Number(c.start_height)).filter((x) => x > 0).sort((a, b) => a - b); if (v.length < 3) return [];
  const mid = v[Math.floor(v.length / 2)]; return cells.filter((c) => Number(c.start_height) > 0 && Math.abs(Number(c.start_height) - mid) > SPREAD_MM);
};
export const fitsSeed = (r: PieceRow, ss: number) => !(ss > 0) || sizeFits(r, ss, ss) || bandFits(r, ss);

/** the returns with the piece details this phone already has; pieces in the grid (used) are left out, and so is an empty return */
export function returnGroups(raw: PolishReturn[], pieces: Pieces | null, used: Set<string>, ss: number): Group[] {
  const by = new Map<string, Pick>(); for (const row of pieces?.seeds ?? []) by.set(row[0], { type: 'seed', row }); for (const row of pieces?.blocks ?? []) by.set(row[0], { type: 'block', row });
  return raw.map((g) => {
    const list = g.pieces.flatMap((p) => (used.has(p.id) ? [] : by.get(p.id) ?? [])).sort((a, b) => Number(a.row[6] ?? Infinity) - Number(b.row[6] ?? Infinity));
    return { ...g, list, ct: list.reduce((s, x) => s + Number(x.row[3] ?? 0), 0), unweighed: list.filter((x) => !(Number(x.row[3]) > 0)).length, heights: spread(list.map((x) => x.row[6])), otherSize: list.filter((x) => !fitsSeed(x.row, ss)).length };
  }).filter((g) => g.list.length > 0);
}
/** colours of the free pieces, most pieces first */
export function colours(pieces: Pieces | null): [string, number][] {
  const n = new Map<string, number>(); for (const r of [...(pieces?.seeds ?? []), ...(pieces?.blocks ?? [])]) if (r[10]) n.set(r[10], (n.get(r[10]) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]);
}

const MONTH = 30 * 86_400_000;
export type ComingKey = 'hold' | 'laser' | 'polish';
export const COMING: Record<ComingKey, string> = { hold: 'Hold for laser', laser: 'At laser', polish: 'At polish' };
/** batches on their way back to the lab, longest wait first; left idle over 30 days they are not coming */
export function comingSoon(cards: Card[], now: number): { k: ComingKey; list: Card[] }[] {
  const of = (c: Card): ComingKey | null => (c.stage === 'ended' ? 'hold' : c.stage === 'laser' ? 'laser' : c.stage === 'polish' ? 'polish' : null);
  const live = cards.filter((c) => of(c) && c.since && now - Date.parse(c.since) < MONTH).sort((a, b) => String(a.since).localeCompare(String(b.since)));
  return (['polish', 'laser', 'hold'] as const).map((k) => ({ k, list: live.filter((c) => of(c) === k) }));
}
/** whole batches back from polish: they go in again as they are (Same-batch continuation), newest first */
export const backWhole = (cards: Card[], now: number) => cards.filter((c) => c.stage === 'polished' && c.since && now - Date.parse(c.since) < MONTH).sort((a, b) => String(b.since).localeCompare(String(a.since)));
export const cardHeights = (c: Card) => spread(Object.values(c.batch.now_heights ?? c.batch.last_cycle?.final_heights ?? {}));
