import type { PieceRow } from './floor';

/** "10x10", "10×10", "10/10", "10*10": a length × width to match (±1 mm, either way round) */
export function sizeQuery(q: string): [number, number] | null {
  const m = /^(\d+(?:\.\d+)?)\s*[x×*/]\s*(\d+(?:\.\d+)?)$/i.exec(q.trim()); return m ? [Number(m[1]), Number(m[2])] : null;
}
const near = (v: number | null | undefined, w: number) => v != null && Math.abs(Number(v) - w) <= 1;
export const sizeFits = (r: PieceRow, l: number, w: number) => (near(r[4], l) && near(r[5], w)) || (near(r[4], w) && near(r[5], l));


/** the next empty cell after `here`, row by row (first row left to right, then the next row), wrapping round; null when the grid is full */
export function nextEmptyCell<C extends { row: number; col: number }>(cells: C[], here: { row: number; col: number }, filled: (row: number, col: number) => boolean): C | null {
  const order = [...cells].sort((a, b) => a.row - b.row || a.col - b.col);
  const k = order.findIndex((x) => x.row === here.row && x.col === here.col);
  return [...order.slice(k + 1), ...order.slice(0, Math.max(0, k))].find((x) => !(x.row === here.row && x.col === here.col) && !filled(x.row, x.col)) ?? null;
}
