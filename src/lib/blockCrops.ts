// Block cropper (owner 24-12-2026): which pieces are on a plotting / growth photo, in which order, and what their crops are called.
// No screen and no canvas here (blockImage.ts has the pictures). The blocks of a photo go left → right, top → bottom,
// as the layout does; each shows the number its piece has in the app (after a hold: 13, 15, 16).
import { rowsOf } from './layout';
import { standardName } from './bulkImages';

export interface CropCell { id: string; cell_no: number; row: number; col: number; piece_type: 'seed' | 'block'; piece_id: string; piece_no: string | null; x_mm?: number | null;
  added_at_cycle?: number | null; held_at_cycle?: number | null; deleted_at?: string | null }

/** the pieces that were in cycle n: added by then, not yet held (held_at_cycle = the first cycle it was left out of) */
export const cellsInCycle = <T extends CropCell>(cells: T[], n: number): T[] =>
  cells.filter((c) => !c.deleted_at && (c.added_at_cycle ?? 1) <= n && (c.held_at_cycle == null || c.held_at_cycle > n)).sort((a, b) => a.row - b.row || a.col - b.col);
/** rows of the pieces really there (layout.rows also counts places switched off) */
export const cropRows = (cells: CropCell[]) => rowsOf(cells);
/** the rows were saved as they lie on the moly (0153). Older batches sit on the old square grid: their rows are only a guess */
export const rowsKnown = (cells: CropCell[]) => cells.length > 0 && cells.every((c) => c.x_mm != null);

export interface CycleTimes { cycle_no: number; end_at: string | null }
/** the cycle a photo belongs to: a cycle's own photo says it; a batch photo is the layout for the cycle after the last one ended before it */
export const photoCycle = (p: { cycle_no?: number | null; taken_at: string }, cycles: CycleTimes[]): number =>
  p.cycle_no ?? cycles.filter((c) => c.end_at && Date.parse(c.end_at) <= Date.parse(p.taken_at)).reduce((m, c) => Math.max(m, c.cycle_no), 0) + 1;

/** "4 6 6-6" → [4, 6, 6, 6] */
export const parseRows = (s: string) => (s.match(/\d+/g) ?? []).map(Number).filter((n) => n > 0 && n <= 30);

/** B-PE08-NOV01-26-C3-07: the photos table has no cycle for a piece photo, so the name carries it (read back by cropCycle) */
export const cropName = (p: { machine?: string | null; run?: string | null; batchNo?: string | null; cycle: number; n: number }) => {
  const end = ['C' + p.cycle, String(p.n).padStart(2, '0')];
  return p.machine && p.run ? standardName('B', p.machine, p.run.replace(/^.*\//, ''), ...end) : standardName('B', p.batchNo ?? 'BATCH', ...end); };
export const cropCycle = (path: string): number | null => { const m = path.match(/\/B-[A-Z0-9-]+-C(\d+)-\d+_[0-9a-fA-F-]{36}\.jpg$/); return m ? Number(m[1]) : null; };

/** a crop is as old as its photo, so cropping an old photo never covers a newer one. A second try on the same photo must win over the first:
 *  one millisecond per half minute since the start of 2026 (17 minutes in a year) keeps them in order. */
export const cropTakenAt = (photoAt: string, now = Date.now()) =>
  new Date(Date.parse(photoAt) + Math.max(0, Math.floor((now - Date.UTC(2026, 0, 1)) / 30_000))).toISOString();

/** the newest crop of each cycle: a photo cropped again replaces the first try in the viewer (nothing is deleted). Rows newest first. */
export const latestCrops = <T extends { storage_path: string }>(rows: T[]): T[] => {
  const seen = new Set<string>(); return rows.filter((r) => { const k = r.storage_path.match(/\/(B-[A-Z0-9-]+-C\d+)-\d+_[0-9a-fA-F-]{36}\.jpg$/)?.[1]; if (!k) return true; if (seen.has(k)) return false; seen.add(k); return true; }); };
