import { describe, expect, it } from 'vitest';
import type { Batch, Floor, LeakRow, Machine, StageRow } from '../src/lib/floor';
import { prepView } from '../src/lib/prepView';

const T0 = Date.parse('2026-12-25T06:00:00Z'); const at = (min: number) => new Date(T0 + min * 60_000).toISOString();
const st = (stage: string, min: number, batch_id: string | null = 'b1', o: Partial<StageRow> = {}): StageRow => ({ id: `${stage}${min}`, stage, result: 'done', data: {}, at: at(min), batch_id, by: 'Rajesh', ...o });
const lt = (min: number, result: 'pass' | 'fail', phase: 'pre' | 'post' = 'pre', batch_id: string | null = 'b1'): LeakRow => ({ id: `l${min}`, phase, result, start_torr: 1, laps: [], at: at(min), by: 'Sunil', batch_id });
const batch = (id: string) => ({ id, batch_no: `P-${id}`, cycles_done: 3, total_pieces: 34, last_cycle: { cycle_no: 3 } }) as unknown as Batch;
const floor = { batches: [batch('b1'), batch('b2')], checklist_steps: [{ step_no: 1, title: 'Wipe chamber' }, { step_no: 2, title: 'Vent' }, { step_no: 3, title: 'Condition check' }] } as unknown as Floor;
const m = (o: Partial<Machine>) => ({ state: 'available', batch: null, cycle: null, prep: null, checklist_done: [], checklist_signed: [], ...o }) as unknown as Machine;
const tell = (v: ReturnType<typeof prepView>) => v!.steps.map((s) => `${s.name} ${s.state}${s.note ? ` (${s.note})` : ''}`);

describe('prep on top of the machine page (owner 25-12-2026)', () => {
  it('cleaning half done: how far, what is next, the cleaning screen', () => {
    const v = prepView(m({ state: 'cleaning', checklist_done: [1], checklist_signed: [{ step_no: 1, at: at(-5), by: 'Rajesh' }] }), floor)!;
    expect([v.title, v.short, v.next, v.view, v.button]).toEqual(['Cleaning · 1 of 2 done', 'Cleaning 1/2', 'Vent', 'checklist', 'Continue prep']); expect(tell(v)[0]).toBe('Machine cleaning part (1 of 2)'); expect(v.last).toEqual({ by: 'Rajesh', at: at(-5), what: 'Wipe chamber' });
  });
  it('only cleaned: a prep step is done, so it is not "Clean · free" any more', () => {
    const v = prepView(m({}), floor)!; expect([v.title, v.short, v.next, v.batch]).toEqual(['Cleaned · no batch picked yet', 'Cleaned', 'Pick a batch', null]); expect(tell(v)[0]).toBe('Machine cleaning done');
  });
  it('chamber loaded: names the batch of the signed steps, not the machine\'s (it has none yet)', () => {
    const v = prepView(m({ prep: { stages: [st('chamber_load', -30)], leak_tests: [] } }), floor)!;
    expect([v.batch?.id, v.cycle, v.title, v.short, v.next, v.view]).toEqual(['b1', 4, 'Prep · 2 of 5 steps done', 'Prep 2/5', 'Condition check', 'start']); expect(v.last?.what).toBe('Chamber load');
  });
  it('steps of another batch are not counted: the newest signed batch leads', () => {
    const v = prepView(m({ prep: { stages: [st('chamber_load', -90, 'b2'), st('condition_check', -80, 'b2', { result: 'pass' }), st('chamber_load', -10, 'b1')], leak_tests: [lt(-70, 'pass', 'pre', 'b2')] } }), floor)!;
    expect(v.batch?.id).toBe('b1'); expect(tell(v)).toEqual(['Machine cleaning done', 'Chamber load done', 'Condition check todo', 'Leak test todo', 'O₂ plasma todo']);
  });
  it('failed leak, half the plasma, ready', () => {
    const ok = [st('chamber_load', -60), st('condition_check', -50, 'b1', { result: 'pass' })];
    expect(tell(prepView(m({ prep: { stages: ok, leak_tests: [lt(-40, 'fail')] } }), floor))[3]).toBe('Leak test fail (Leak rate failed)');
    const half = prepView(m({ prep: { stages: [...ok, st('o2_treatment', -20)], leak_tests: [lt(-40, 'pass')] } }), floor)!; expect(tell(half).slice(3)).toEqual(['Leak test done', 'O₂ plasma part (1 of 2)']); expect(half.next).toBe('O₂ round 2');
    expect(prepView(m({ prep: { stages: [...ok, st('o2_treatment', -20), st('o2_treatment', -10)], leak_tests: [lt(-40, 'pass')] } }), floor)!.title).toBe('Prep done · ready to start');
    expect(tell(prepView(m({ prep: { stages: [st('chamber_load', -60), st('condition_check', -50, 'b1', { result: 'fail' })], leak_tests: [] } }), floor))[2]).toBe('Condition check fail (failed)');
  });
  it('after Shut down: what is done and Continue shutdown', () => {
    const c = { id: 'c1', cycle_no: 4, shutdown_at: at(-60), stages: [st('chamber_open', -20)], leak_tests: [lt(-40, 'pass', 'post')] } as unknown as Machine['cycle'];
    const v = prepView(m({ state: 'operational', batch: batch('b1'), cycle: c }), floor)!; expect([v.kind, v.cycle, v.title, v.short, v.next, v.view, v.button]).toEqual(['shutdown', 4, 'Shut down · 2 of 3 steps done', 'Post-cycle 2/3', 'Back-side cleaning', 'end', 'Continue shutdown']);
    expect(tell(v).slice(0, 4)).toEqual(['Shut down done', 'Post-leak test done', 'Chamber open photo done', 'Back-side cleaning todo']);
  });
  it('nothing to continue: needs cleaning, growing, in maintenance', () => { for (const s of ['prep_needed', 'operational', 'down'] as const) expect(prepView(m({ state: s, cycle: s === 'operational' ? ({ id: 'c', cycle_no: 1 } as Machine['cycle']) : null }), floor)).toBeNull(); });
});
