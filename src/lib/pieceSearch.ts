import { batchName, nameMatch } from './batchName';
import type { PieceRow } from './floor';
import { numMatch } from './numMatch';
import { fromShortCode } from './shortcode';

/** "10x10", "10×10", "10/10", "10*10": a length × width to match (±1 mm, either way round) */
export function sizeQuery(q: string): [number, number] | null {
  const m = /^(\d+(?:\.\d+)?)\s*[x×*/]\s*(\d+(?:\.\d+)?)$/i.exec(q.trim()); return m ? [Number(m[1]), Number(m[2])] : null;
}
const near = (v: number | null | undefined, w: number) => v != null && Math.abs(Number(v) - w) <= 1;
export const sizeFits = (r: PieceRow, l: number, w: number) => (near(r[4], l) && near(r[5], w)) || (near(r[4], w) && near(r[5], l));

/** Make-a-batch filters (owner 16-12-2026): height range (mm, blank = open), square size ±1 mm (null = any) and a quick search:
 *  machine · run name ("PE04 May 01"), piece no., barcode / short code (S1001, B3462), ct or a size ("10x10"). */
export function pieceFilter({ hMin, hMax, size, q }: { hMin: string; hMax: string; size: number | null; q: string }): (r: PieceRow) => boolean {
  const lo = hMin.trim() === '' ? -Infinity : Number(hMin), hi = hMax.trim() === '' ? Infinity : Number(hMax);
  const t = q.trim(), tl = t.toLowerCase(), code = fromShortCode(t), sz = sizeQuery(t);
  return (r) => {
    if ((lo > -Infinity || hi < Infinity) && (r[6] == null || Number(r[6]) < lo || Number(r[6]) > hi)) return false;
    if (size != null && !sizeFits(r, size, size)) return false;
    if (!t) return true;
    return r[1].toLowerCase().includes(tl) || r[2] === t || r[2] === code || r[1] === code
      || (/[a-z]/i.test(t) && !!(r[8] || r[9]) && nameMatch(t, batchName(r[8], r[9])))
      || (sz ? sizeFits(r, sz[0], sz[1]) : !/[a-z]/i.test(t) && numMatch(t, r[3]));
  };
}


/** the next empty cell after `here`, row by row (first row left to right, then the next row), wrapping round; null when the grid is full */
export function nextEmptyCell<C extends { row: number; col: number }>(cells: C[], here: { row: number; col: number }, filled: (row: number, col: number) => boolean): C | null {
  const order = [...cells].sort((a, b) => a.row - b.row || a.col - b.col);
  const k = order.findIndex((x) => x.row === here.row && x.col === here.col);
  return [...order.slice(k + 1), ...order.slice(0, Math.max(0, k))].find((x) => !(x.row === here.row && x.col === here.col) && !filled(x.row, x.col)) ?? null;
}
