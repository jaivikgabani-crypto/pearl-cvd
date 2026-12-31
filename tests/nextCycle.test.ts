// Make a batch is one flow (0206): more than half from one batch and cycle = its next cycle.
import { describe, expect, it } from 'vitest';
import type { Batch } from '../src/lib/floor';
import { cellRows, majority, majorityText, NO_PARENTS, type Parents, planOf, waiting, withWaiting } from '../src/lib/nextCycle';

const cell = (n: number) => ({ cell_no: n, id: `c${n}`, row: 1, col: n, x: 0, y: 0, piece_type: 'block' as const, piece_id: `p${n}`, piece_no: `B${n}`, start_weight: 1, start_width: 10, start_height: 2 });
const batch = (o: Partial<Batch> = {}) => ({ id: 'M', batch_no: 'P1', ident_machine: 'PE08', ident_run: 'APR03-26', seed_size: 10, holder_size: 80, status: 'loaded', cells: [1, 2, 3, 4].map(cell), cycles_done: 9, total_pieces: 4, total_weight: 4,
  last_cycle: { cycle_no: 9, is_final: false, end_at: '2026-12-01', chocolate: null, final_heights: { 1: 2.1, 2: 2.2 }, output: 'pieces' }, ...o }) as unknown as Batch;
const live = [batch()]; const ids = (...n: string[]) => n;
const parents: Parents = withWaiting({ batches: { X: { no: 'P2', machine: 'PE10', machine_id: 'm', run: 'MAY01-26', cycle: 3, state: 'closed' } }, pieces: { x1: ['X', 3], x2: ['X', 3], x3: ['X', 2] } }, live);

describe('majority', () => {
  it('same pieces, fewer pieces, or top-ups with more than half: the next cycle', () => {
    for (const list of [ids('p1', 'p2', 'p3', 'p4'), ids('p1', 'p2'), ids('p1', 'p2', 'p3', 'f1', 'f2')]) expect(planOf(majority(list, parents), live, false).kind).toBe('next');
    expect(majorityText(majority(ids('p1', 'p2', 'p3', 'f1'), parents)!)).toBe('3 of 4 pcs from C9 · +1 added');
  });
  it('half or less is a new batch', () => {
    expect(planOf(majority(ids('p1', 'p2', 'f1', 'f2'), parents), live, false).kind).toBe('new');
    expect(planOf(majority(ids('p1', 'x1', 'f1'), parents), live, false).kind).toBe('new');
  });
  it('“Start as new batch” always wins', () => expect(planOf(majority(ids('p1', 'p2'), parents), live, true).kind).toBe('new'));
  it('a closed batch is gone on from; its pieces held at an earlier cycle do not count', () => {
    expect(planOf(majority(ids('x1', 'x2', 'f'), parents), live, false).kind).toBe('after');
    expect(majority(ids('x3'), parents)).toBeNull();
  });
  it('a final or already continued batch is never gone on from', () => {
    for (const state of ['final', 'continued', 'bare'] as const) expect(planOf(majority(ids('x1'), { ...NO_PARENTS, pieces: parents.pieces, batches: { X: { ...parents.batches.X, state } } }), [], false).kind).toBe('new');
  });
});
describe('waiting batches', () => {
  it('only batches that can go back in are offered', () => expect(waiting({ batches: [batch(), batch({ id: 'N', cycles_done: 0, last_cycle: null })] }).map((b) => b.id)).toEqual(['M']));
  it('a piece carries its latest height, else none', () => expect(cellRows(batch()).map((x) => x.row[6])).toEqual([2.1, 2.2, null, null]));
});
