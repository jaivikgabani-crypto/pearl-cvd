// The holder layout, one set of rules for every screen (owner 23-12-2026): the rows on the moly (4-6-6-6-6-4), numbers left → right and
// top → bottom, moving pieces between places, and which piece has which defect. The number belongs to the PLACE; height, size and defects
// belong to the PIECE and move with it. Places are in mm from the holder's centre (y grows to the front). No screen code here.
import { ISSUES } from './runInsight';

/** saved on the batch (0153): pieces per row from the back, seed size in mm, places switched off ("row-place", counted from 1) */
export interface Layout { rows: number[]; size: number; off?: string[] }
export interface Slot { row: number; col: number; x: number; y: number }
type Spot = { row: number; col: number; x?: number | null; y?: number | null };
export const GAP = 0.5, RIM = 1;
const MAX_ROWS = 40;

/** numbers left → right, top → bottom: the only numbering rule (the server counts the same way) */
export const numberCells = <T extends { row: number; col: number }>(cs: T[]): (T & { cell_no: number })[] =>
  [...cs].sort((a, b) => a.row - b.row || a.col - b.col).map((c, i) => ({ ...c, cell_no: i + 1 }));

/** the places of a layout: every row centred on the moly, so a row of 4 between rows of 5 sits half a place in */
export function rowSlots(rows: number[], size: number, gap = GAP): Slot[] {
  if (!Array.isArray(rows)) return [];   // a saved copy without rows (before 0153)
  const p = size + gap, wide = Math.max(0, ...rows);
  return rows.flatMap((n, r) => Array.from({ length: n }, (_, k) => ({ row: r + 1, col: Math.floor((wide - n) / 2) + k + 1, x: (k - (n - 1) / 2) * p, y: (r - (rows.length - 1) / 2) * p })));
}
/** "row-place" of each slot, the place counted from 1 in its own row */
export const slotKey = (s: { row: number; col: number }, rows: number[]) => `${s.row}-${s.col - Math.floor((Math.max(0, ...rows) - rows[s.row - 1]) / 2)}`;
export const activeSlots = (l: Layout | null | undefined) => { if (!Array.isArray(l?.rows)) return []; const off = new Set(l.off ?? []); return rowSlots(l.rows, l.size).filter((s) => !off.has(slotKey(s, l.rows))); };

/** how many seeds a row can take: `fit` = whole seeds inside the free rim, `max` = every centre still on the moly (tight, allowed with a warning) */
export function rowRoom(r: number, rowCount: number, size: number, D: number): { fit: number; max: number } {
  const p = size + GAP, y = Math.abs(r - (rowCount - 1) / 2) * p;
  const half = (R: number, up: number) => (R > up ? Math.sqrt(R * R - up * up) : -1);
  const in_ = half(D / 2 - RIM, y + size / 2), on = half(D / 2, y);
  return { fit: in_ < 0 ? 0 : Math.max(0, Math.floor((2 * in_ + GAP + 1e-9) / p)), max: on < 0 ? 0 : Math.min(60, Math.floor((2 * on + 1e-9) / p) + 1) };
}
/** rows that stick out over the rim of the moly (warned, not blocked) */
export const tightRows = (rows: number[], size: number, D: number) => rows.flatMap((n, r) => (n > rowRoom(r, rows.length, size, D).fit ? [r + 1] : []));
/** can one more row still be added */
export const roomForRow = (rows: number[], size: number, D: number) => rows.length < MAX_ROWS && rowRoom(rows.length, rows.length + 1, size, D).max > 0;
/** rows of the best fit, from its places */
export const rowsOf = (cells: { row: number }[]) => { const m = new Map<number, number>(); cells.forEach((c) => m.set(c.row, (m.get(c.row) ?? 0) + 1)); return [...m].sort((a, b) => a[0] - b[0]).map(([, n]) => n); };

/** the rows changed (− / +): each piece keeps its place in its row. When a place is taken away the row closes up; a piece that has no place
 *  left keeps its old spot (the page then finds the nearest free one, or says it does not fit). */
export function refitRows<T extends Slot>(cells: T[], was: number[], rows: number[], size: number): T[] {
  const slots = rowSlots(rows, size); const at = (c: T) => Number(slotKey(c, was).split('-')[1]) - 1;
  return cells.map((c) => { if (!was[c.row - 1]) return c;
    const mates = cells.filter((x) => x.row === c.row).sort((a, b) => a.col - b.col); const n = rows[c.row - 1] ?? 0;
    const k = mates.every((x) => at(x) < n) ? at(c) : mates.indexOf(c);
    const s = slots.filter((x) => x.row === c.row)[k]; return s ? { ...c, ...s } : c; });
}

/** drag & drop / tap-to-swap: the piece at `from` goes to `to`; a piece already there takes the old place. Pieces keep everything else. */
export function movePiece<T extends Slot>(cells: T[], from: { row: number; col: number }, to: Slot): T[] {
  const at = (c: T, s: { row: number; col: number }) => c.row === s.row && c.col === s.col;
  const a = cells.find((c) => at(c, from)); if (!a || at(a, to)) return cells;
  const back = { row: a.row, col: a.col, x: a.x, y: a.y }, go = { row: to.row, col: to.col, x: to.x, y: to.y };
  return cells.map((c) => (c === a ? { ...c, ...go } : at(c, to) ? { ...c, ...back } : c));
}

/** new rows for pieces that keep their numbers (0162, a re-pack): lowest number first, left → right, top → bottom. Only the place changes; a held
 *  piece leaves a gap in the numbers. null when the rows do not make exactly this many places. */
export function packRows<T extends { cell_no: number }>(cells: T[], rows: number[], size: number): (T & Slot)[] | null {
  const s = rowSlots(rows, size); if (!cells.length || s.length !== cells.length) return null;
  return [...cells].sort((a, b) => a.cell_no - b.cell_no).map((c, i) => ({ ...c, ...s[i] }));
}
/** may the rows of n pieces be set without a Shift Incharge (0162): none are saved yet, or pieces were held since they were saved */
export const rowsFree = (l: Layout | null | undefined, n: number) => !l?.rows?.length || activeSlots(l).length !== n;
/** what is wrong with typed or read rows, in words; null = they can be saved */
export function rowsProblem(rows: number[], n: number, size: number, D: number): string | null {
  const total = rows.reduce((a, b) => a + b, 0);
  if (total !== n) return `These rows make ${total} pieces, ${n} go in.`;
  if (!(size > 0) || !(D > size) || D > 200) return 'Enter the holder Ø and the seed size (mm).';
  const off = rows.flatMap((x, r) => (x > rowRoom(r, rows.length, size, D).max ? [r + 1] : []));
  return off.length ? `Row ${off.join(', ')} runs off the Ø ${D} mm holder.` : null;
}
/** the part of a save that carries new rows (0162) */
export const rowsPayload = (cells: (Slot & { id?: string })[], rows: number[], size: number) =>
  ({ layout: { rows, size }, cells: cells.map((c) => ({ cell_id: c.id, row: c.row, col: c.col, x: c.x, y: c.y })) });

/** how far a piece sticks out over the edge of the moly, mm (0 = inside): its farthest corner against the real Ø, never a drawn-up one */
export const overEdge = (c: { x: number; y: number }, size: number, D: number) => { const o = Math.hypot(Math.abs(c.x) + size / 2, Math.abs(c.y) + size / 2) - D / 2; return o > 0.05 ? o : 0; };

/** where the pieces of a saved batch sit, in mm, to scale (owner 23-12-2026: "no grid": holder Ø, piece size and pieces per row). A batch with
 *  saved mm is drawn as saved. An older one has only row and place: every row is centred on the moly at the piece size, and the group moves up or
 *  down only when that takes less over the edge. `D` is always the saved Ø (null Ø: `known` false, a circle just round the pieces). A piece that
 *  still sticks out does so in the picture too. `real`: free places are drawn too but do not move the pieces. */
export function placeCells<T extends Spot>(cells: T[], b: { seed_size: number | null; holder_size: number | null; layout?: Layout | null }, real: (c: T) => boolean = () => true): { cells: (T & Slot)[]; size: number; D: number; known: boolean } {
  const wide = Math.max(1, ...cells.map((c) => Math.max(c.row, c.col))), known = Number(b.holder_size) > 0;
  const size = Number(b.layout?.size) || Number(b.seed_size) || (known ? Number(b.holder_size) / wide : 10);
  const saved = (c: T) => c.x != null && c.y != null; const old = cells.filter((c) => !saved(c)), base = old.some(real) ? old.filter(real) : old;
  const mid = (v: number[]) => (Math.min(...v) + Math.max(...v)) / 2;
  const allCol = base.length ? mid(base.map((c) => c.col)) : 0, midRow = base.length ? mid(base.map((c) => c.row)) : 0; const cols = new Map<number, number[]>();
  for (const c of base) cols.set(c.row, [...(cols.get(c.row) ?? []), c.col]);
  const rows = [...cols].map(([r, v]) => ({ half: ((Math.max(...v) - Math.min(...v) + 1) * size) / 2, y: (r - midRow) * size }));
  const far = (up: number) => Math.max(0, ...rows.map((r) => Math.hypot(r.half, Math.abs(r.y + up) + size / 2)));
  let up = 0;
  if (known && far(0) > Number(b.holder_size) / 2 + 0.05) {   // the best height for the group: `far` has one lowest point
    let lo = -Number(b.holder_size) / 2, hi = -lo;
    for (let i = 0; i < 60; i++) { const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3; if (far(m1) <= far(m2)) hi = m2; else lo = m1; }
    up = (lo + hi) / 2;
  }
  const out = cells.map((c) => (saved(c) ? { ...c, x: Number(c.x), y: Number(c.y) } : { ...c, x: (c.col - (cols.has(c.row) ? mid(cols.get(c.row)!) : allCol)) * size, y: (c.row - midRow) * size + up }));
  const need = 2 * Math.max(size / 2, ...out.map((c) => Math.hypot(Math.abs(c.x) + size / 2, Math.abs(c.y) + size / 2)));
  return { cells: out, size, D: known ? Number(b.holder_size) : need, known };
}

/** the free places of a saved batch, for a piece added at Start cycle: its own rows (with mm), or the old square grid (row and place only) */
export function freeSlots(cells: Spot[], b: { seed_size: number | null; layout?: Layout | null }, squareGrid: { row: number; col: number }[]): (Spot & { x?: number; y?: number })[] {
  const used = new Set(cells.map((c) => `${c.row}-${c.col}`));
  return (b.layout?.rows?.length ? rowSlots(b.layout.rows, Number(b.layout.size) || Number(b.seed_size)) : squareGrid).filter((s) => !used.has(`${s.row}-${s.col}`));
}

// ── forms and the version of the numbers they were opened with (0153)
type Ver = { layout_version?: number | null } | null | undefined;
export const layoutVer = (b: Ver) => Number(b?.layout_version ?? 0);
/** a draft typed against older numbers is never filled into the new ones */
export const verKey = (key: string, b: Ver) => (layoutVer(b) ? `${key}:v${layoutVer(b)}` : key);

// ── defects by piece
export interface DefectRow { id: string; at: string; by: string | null; defects: Record<string, number>; /** defect → piece ids; "any" = marked without naming the defect */ cells: Record<string, string[]>; note: string | null; /** still on this phone */ waiting?: boolean }
export interface DefectClear { cell_id: string; defect: string; at: string; by: string | null; note: string | null }
export const TAG: Record<string, string> = { dots: 'DT', inclusion: 'IN', cloud: 'CL', crack: 'CR', poly: 'PO', move: 'MV', heat: 'HT', colour: 'DL', any: '!' };
export const defectLabel = (k: string) => ISSUES.find((i) => i.key === k)?.label ?? (k === 'any' ? 'Marked' : k);
export const isSerious = (k: string) => !!ISSUES.find((i) => i.key === k)?.serious;
export interface Seen { key: string; at: string; by: string | null; note: string | null; waiting?: boolean; /** marked "not there" after this report */ cleared?: DefectClear }
export interface PieceState { /** defects on the piece now, serious first */ now: string[]; tone: 'red' | 'amber' | null; /** every report on it, newest first */ seen: Seen[] }

/** cell id → its defects, from every report of the cycle. A "not there" takes out what was reported before it; a later report counts again. */
export function pieceStates(c: { defect_log?: DefectRow[] | null; defect_clears?: DefectClear[] | null } | null | undefined): Map<string, PieceState> {
  const out = new Map<string, PieceState>();
  for (const r of c?.defect_log ?? []) for (const [key, ids] of Object.entries(r?.cells ?? {})) for (const id of Array.isArray(ids) ? ids : []) {   // a saved copy may hold another shape
    const cleared = (c?.defect_clears ?? []).find((x) => x.cell_id === id && x.defect === key && Date.parse(x.at) >= Date.parse(r.at));
    const s = out.get(id) ?? { now: [], tone: null, seen: [] }; out.set(id, s);
    s.seen.push({ key, at: r.at, by: r.by, note: r.note, waiting: r.waiting, cleared });
    if (!cleared && !s.now.includes(key)) s.now.push(key);
  }
  for (const s of out.values()) {
    s.seen.sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? ''))); s.now.sort((a, b) => Number(isSerious(b)) - Number(isSerious(a)));
    if (s.now.length > 1) s.now = s.now.filter((k) => k !== 'any');   // "marked" says nothing once a defect is named
    s.tone = !s.now.length ? null : s.now.some(isSerious) ? 'red' : 'amber';
  }
  return out;
}
/** reported with a number of pieces but on no piece of the map: "2 Dots" */
export const unplaced = (c: { defect_log?: DefectRow[] | null } | null | undefined) =>
  (c?.defect_log ?? []).flatMap((r) => Object.entries(r?.defects ?? {}).filter(([k, n]) => Number(n) > 0 && !(r.cells?.[k]?.length)).map(([k, n]) => ({ id: `${r.id}-${k}`, text: `${n} ${defectLabel(k)}`, at: r.at, by: r.by })));
/** what is written in a cell: "CR", or "CR+2" when there is more */
export const tagText = (keys: string[]) => (keys.length ? `${TAG[keys[0]] ?? keys[0].slice(0, 2).toUpperCase()}${keys.length > 1 ? `+${keys.length - 1}` : ''}` : '');

/** a saved holder on a CSS grid (height entry, result): the grid column of each cell in half cells, so a row that sits half a place in is
 *  drawn half a place in. Every cell spans 2 columns. */
export function halfCols<T extends Spot>(cells: T[]): { cols: number; rows: number; at: (c: T) => { gridColumn: string; gridRow: number } } {
  const real = cells.length > 0 && cells.every((c) => c.x != null); const rs = [...new Set(cells.map((c) => c.row))].sort((a, b) => a - b);
  const xs = real ? cells.map((c) => Number(c.x)) : cells.map((c) => c.col); const x0 = Math.min(...xs);
  const gaps = real ? cells.flatMap((a) => cells.filter((b) => b.row === a.row && Number(b.x) > Number(a.x)).map((b) => Number(b.x) - Number(a.x))) : [1];
  const pitch = gaps.length ? Math.min(...gaps) : 1;
  const k = (c: T) => Math.round(((real ? Number(c.x) : c.col) - x0) / (pitch / 2));
  return { cols: cells.length ? Math.max(...cells.map(k)) + 2 : 2, rows: rs.length, at: (c) => ({ gridColumn: `${k(c) + 1} / span 2`, gridRow: real ? rs.indexOf(c.row) + 1 : c.row - rs[0] + 1 }) };
}
