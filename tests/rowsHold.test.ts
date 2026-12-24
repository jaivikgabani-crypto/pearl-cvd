// 0162 (24-12-2026): rows for pieces that keep their numbers, what the detector counts on a photo, the starting weight in Edit result.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { find } from '../src/lib/blockFind';
import { type Floor, project } from '../src/lib/floor';
import { packRows, rowsFree, rowsPayload, rowsProblem } from '../src/lib/layout';
import type { OutboxItem } from '../src/lib/db';
import { type EditableCycle, editDiff, editForm } from '../src/lib/resultEdit';
import { plate } from './fixtures/plate';

const cells = (nos: number[]) => nos.map((n) => ({ id: `c${n}`, cell_no: n, start_height: n / 10 }));
describe('rows of a re-packed batch', () => {
  it('goes left to right, top to bottom in number order; ids and heights stay with their piece, a held number is a gap', () => {
    const p = packRows(cells([6, 1, 2, 4, 5]), [2, 3], 10)!;   // 3 is held
    expect(p.map((c) => [c.row, c.cell_no, c.id, c.start_height])).toEqual([[1, 1, 'c1', 0.1], [1, 2, 'c2', 0.2], [2, 4, 'c4', 0.4], [2, 5, 'c5', 0.5], [2, 6, 'c6', 0.6]]);
    expect(p.slice(2).map((c) => c.x)).toEqual([-10.5, 0, 10.5]); expect(rowsPayload(p, [2, 3], 10).cells[2]).toEqual({ cell_id: 'c4', row: 2, col: 1, x: -10.5, y: 5.25 });
  });
  it('32 pieces of an old batch: 4-6-6-6-6-4 keeps 1–32', () => {
    const p = packRows(cells(Array.from({ length: 32 }, (_, i) => i + 1)), [4, 6, 6, 6, 6, 4], 10)!; expect(p.map((c) => c.cell_no)).toEqual(p.map((_, i) => i + 1)); expect(new Set(p.map((c) => `${c.row}-${c.col}`)).size).toBe(32); });
  it('says what is wrong: the total, a row number that cannot be, no Ø; a long row is fine (owner 24-12-2026)', () => {
    expect(rowsProblem([4, 6, 6, 6, 6, 4], 32, 10, 80)).toBeNull(); expect(rowsProblem([4, 6], 11, 10, 80)).toBe('These rows make 10 pieces, 11 go in.');
    expect(rowsProblem([12], 12, 10, 80)).toBeNull(); expect(rowsProblem([61], 61, 1, 80)).toContain('1 to 60'); expect(rowsProblem([3, 0], 3, 10, 80)).toContain('1 to 60'); expect(rowsProblem([2], 2, 10, 0)).toContain('holder Ø'); expect(packRows(cells([1]), [2], 10)).toBeNull(); });
  it('free to set: nothing saved, or a piece was held since; full saved rows need a Shift Incharge', () => {
    expect(rowsFree(null, 5)).toBe(true); expect(rowsFree({ rows: [2, 3], size: 10 }, 5)).toBe(false); expect(rowsFree({ rows: [2, 3], size: 10 }, 4)).toBe(true); expect(rowsFree({ rows: [2, 3], size: 10, off: ['1-1'] }, 4)).toBe(false); });
  it('Start cycle with new rows shows them at once on this phone', () => {
    const f = { machines: [{ id: 'm1', code: 'PE01', state: 'available', batch: null, cycle: null, checklist_done: [] }], batches: [{ id: 'b1', batch_no: 'P1', seed_size: 10, holder_size: 80, cycles_done: 1, layout: { rows: [3], size: 10 },
      last_cycle: { cycle_no: 1, output: 'pieces', final_heights: { 1: 1.1, 2: 1.2, 3: 1.3 } }, cells: cells([1, 2, 3]).map((c) => ({ ...c, row: 1, col: c.cell_no, piece_type: 'seed', piece_no: `S${c.cell_no}` })) }], recipes: [], molies: [], checklist_steps: [] } as unknown as Floor;
    const p = rowsPayload(packRows(cells([1, 3]), [1, 1], 10)!, [1, 1], 10);
    const m = project(f, [{ client_id: 'x', kind: 'cycle.start', status: 'sent', device_time: '2026-12-24T05:00:00Z', payload: { cycle_id: 'y', machine_id: 'm1', batch_id: 'b1', start_at: '2026-12-24T05:00:00Z', hold: [{ cell_no: 2 }], ...p } } as unknown as OutboxItem]).machines[0];
    expect(m.batch!.cells.map((c) => [c.cell_no, c.row, c.id])).toEqual([[1, 1, 'c1'], [3, 2, 'c3']]); expect(m.batch!.layout?.rows).toEqual([1, 1]); expect(m.cycle!.start_heights).toEqual({ 1: 1.1, 3: 1.3 }); });
});

describe('rows read from the photo', () => {   // counted without being told the number of pieces: a wrong number would bend the rows
  for (const rows of [[4, 6, 6, 6, 6, 4], [5, 6, 7, 7, 6, 5]]) it(rows.join('-'), () => { expect(find({ img: plate(rows).img, rows: null, total: 0 })[0]?.rows).toEqual(rows); }, 60_000);
});

describe('Edit result: starting weight', () => {
  const c = { cycle_id: 'c', cycle_no: 1, output: 'chocolate', output_weight: 9, weight_entering: 60, is_final: false, end_reason_id: null, end_at: null, run_hours: 10, heights: {} } as EditableCycle; const was = editForm(c, [], (x) => x);
  it('sends only the corrected weight', () => { const d = editDiff(was, { ...was, inW: '6' }, (x) => x); expect(d.patch).toEqual({ weight_entering: 6 }); expect(d.words).toEqual(['Starting weight 60 → 6 ct']); expect(editDiff(was, { ...was, inW: '60.0' }, (x) => x).patch).toEqual({}); });
  it('never empty or 0', () => { expect(editDiff(was, { ...was, inW: '' }, (x) => x).error).toContain('starting weight'); expect(editDiff(was, { ...was, inW: '0' }, (x) => x).error).toContain('starting weight'); });
});

describe('rules the screens must keep', () => {
  const src = (f: string) => readFileSync(`src/components/${f}`, 'utf8');
  it('Make a batch never asks for a moly', () => expect(src('floor/LoadBatch.tsx')).not.toMatch(/MolyPicker|moly_ids|moly_stacking/));
  it('Start cycle never adds a piece', () => expect(src('floor/StartCycle.tsx')).not.toMatch(/PiecePicker|\badd:/));
});
