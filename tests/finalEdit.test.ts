import { describe, expect, it } from 'vitest';
import type { OutboxItem } from '../src/lib/db';
import { finalRequestLine, finalState, finalWarning } from '../src/lib/finalCheck';
import { type Batch, batchWhere, type Floor, type Machine, project, refusedText } from '../src/lib/floor';
import { type EditableCycle, editDiff, editForm, endedAs } from '../src/lib/resultEdit';

describe('Final guardrail (0149)', () => {
  it('warns under 3.0 mm with the height and the cycle', () => {
    expect(finalWarning(0.52, 1)).toBe('Average final height is only 0.52 mm (Cycle 1). Final batches cannot run another cycle. Are you sure?');
    expect(finalWarning(2.99, 4)).toContain('2.99 mm (Cycle 4)'); expect(finalWarning(3, 4)).toBeNull(); expect(finalWarning(null, 4)).toBeNull();
  });
  it('always warns on cycle 1', () => { expect(finalWarning(5, 1)).toContain('only Cycle 1'); expect(finalWarning(null, 1)).toContain('only Cycle 1'); });
  it('is locked only with an Admin PIN', () => { expect(finalState(true, false)).toBe('pending'); expect(finalState(true, true)).toBe('final'); expect(finalState(false, true)).toBe('none'); });
  it('the desk line', () => {
    expect(finalRequestLine({ cycle_id: 'c', batch_id: 'b', batch_no: 'P1120', machine: 'PE09', ident_machine: 'PE07', ident_run: 'DEC01-26', cycle_no: 1, avg_final: 0.52, output: 'pieces', weight: 1, chocolate_no: null, at: '', by: 'Asha' }))
      .toMatch(/^PE09 · DEC 01(-26)? · C1 \(from PE07, P1120\) · 0\.52 mm · marked Final by Asha$/);
  });
  const end = (extra: Record<string, unknown>) => {
    const batch = { id: 'b', batch_no: 'P1', cells: [], cycles_done: 0, total_weight: 1, weight_now: 1 };
    const m = { id: 'm1', code: 'PE05', state: 'operational', since: '', checklist_done: [], batch, cycle: { id: 'c1', cycle_no: 1, start_at: '2026-12-01T00:00:00Z' }, last_reading: null } as unknown as Machine;
    const f = { server_time: '', machines: [m], batches: [], recipes: [], reasons: [], checklist_steps: [], colors: [], stress: [], molies: [] } as unknown as Floor;
    const it0: OutboxItem = { client_id: 'x', kind: 'cycle.end', payload: { cycle_id: 'c1', machine_id: 'm1', end_at: '2026-12-02T00:00:00Z', free_machine: true, result: 'pieces', pieces_weight: 2, heights: [], ...extra }, device_time: '2026-12-02T00:00:00Z', person_session_id: 'p', status: 'pending', attempts: 0, created_at: 1 };
    return project(f, [it0]).batches!;
  };
  it('a Final without an Admin keeps the batch on the list, waiting', () => {
    const [b] = end({ is_final: true }); expect(b.last_cycle?.final_pending).toBe(true); expect(b.last_cycle?.is_final).toBe(false); expect(batchWhere(b).blocked).toContain('waits for the Admin');
    expect(end({ is_final: true, final_approved_by: 'adm' })).toHaveLength(0);
    expect(batchWhere(end({ is_final: false })[0]).blocked).toBeUndefined();
  });
  it('kept for the next cycle: ready again', () => { const [b] = end({ is_final: true }); const kept = { ...b, last_cycle: { ...b.last_cycle!, final_pending: false } } as Batch; expect(batchWhere(kept).blocked).toBeUndefined(); });
});

describe('Admin Edit result', () => {
  const cells = [{ id: 'a', cell_no: 1, row: 1, col: 1 }, { id: 'b', cell_no: 2, row: 1, col: 2 }, { id: 'held', cell_no: 3, row: 1, col: 3 }];
  const c: EditableCycle = { cycle_id: 'c1', cycle_no: 1, output: 'chocolate', output_weight: 20.5, is_final: true, end_reason_id: 'r1', end_at: '2026-12-02T00:00:00Z', run_hours: 24, chocolate_no: 'CH_9', heights: { a: [0.3, 0.5], b: [0.3, 0.54] } };
  const was = editForm(c, cells, (x) => x);
  it('starts from the saved result, without held cells', () => { expect(was.heights).toEqual({ 1: '0.5', 2: '0.54' }); expect(was.weight).toBe('20.5'); });
  it('sends nothing when nothing changed, also when the number is only written differently', () => {
    expect(editDiff(was, was, (x) => x).patch).toEqual({}); expect(editDiff(was, { ...was, weight: '20.50', heights: { 1: '0.50', 2: '0.54' } }, (x) => x).patch).toEqual({});
  });
  it('sends only what changed', () => {
    const d = editDiff(was, { ...was, isFinal: false, heights: { ...was.heights, 2: '0.62' } }, (x) => x);
    expect(d.error).toBeNull(); expect(d.patch).toEqual({ is_final: false, heights: [{ cell_no: 2, final: 0.62 }] }); expect(d.words).toHaveLength(2);
  });
  it('refuses an emptied height, weight or end time', () => {
    expect(editDiff(was, { ...was, heights: { 1: '', 2: '0.54' } }, (x) => x).error).toContain('cell 1');
    expect(editDiff(was, { ...was, weight: '' }, (x) => x).error).toContain('weight'); expect(editDiff(was, { ...was, end: '' }, (x) => x).error).toContain('end time');
  });
  it('says how it ended', () => {
    expect(endedAs(c)).toBe('Chocolate (CH_9)'); expect(endedAs({ output: 'pieces' })).toBe('Separate pieces'); expect(endedAs({ output: null })).toBeNull();
  });
  it('server refusals read as plain words', () => {
    expect(refusedText('FINAL_LOCKED (Cycle 2 has already started)')).toBe('Cycle 2 has already started.');
    expect(refusedText('NOTHING_CHANGED')).toContain('Nothing was changed'); expect(refusedText('PICK_A_BATCH')).toBe('PICK A BATCH');
  });
});
