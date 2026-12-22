import { describe, expect, it } from 'vitest';
import { agoShort, byOperator, machinePrep, pickerLine, postOf, prepOf, relayText, shiftStart, snapshotActivity } from '../src/lib/prepFlow';
import { cleaningSigners } from '../src/lib/sop';
import type { LeakRow, Machine, StageRow } from '../src/lib/floor';

const T0 = Date.parse('2026-12-21T10:00:00Z');
const at = (min: number) => new Date(T0 + min * 60_000).toISOString();
const st = (stage: string, min: number, by = 'Rajesh', result: StageRow['result'] = 'done', data: Record<string, unknown> = {}): StageRow => ({ id: `${stage}${min}`, stage, result, data, at: at(min), by });
const lk = (min: number, result: 'pass' | 'fail', by = 'Asha'): LeakRow => ({ id: `l${min}`, phase: 'pre', result, start_torr: 0.0096, laps: [60, 60, 60], at: at(min), by });

describe('prepOf', () => {
  it('walks Prep → Leak → O₂ → Start', () => {
    expect(prepOf([], [])).toMatchObject({ rail: 1, label: 'Prep 1/3', next: 'Chamber load', last: null });
    expect(prepOf([st('chamber_load', 0)], [])).toMatchObject({ rail: 1, label: 'Prep 2/3', next: 'Condition check', last: { by: 'Rajesh' } });
    expect(prepOf([st('chamber_load', 0), st('condition_check', 5, 'R', 'fail')], []).next).toBe('Rework, then re-check');
    const cond = [st('chamber_load', 0), st('condition_check', 5, 'Rajesh', 'pass')];
    expect(prepOf(cond, [])).toMatchObject({ rail: 2, next: 'Pre-leak test' });
    expect(prepOf(cond, [lk(10, 'fail')])).toMatchObject({ rail: 2, label: 'Leak · 1 fail', next: 'Escalation, then re-test', last: { by: 'Asha' } });
    expect(prepOf([...cond, st('o2_treatment', 30)], [lk(10, 'fail'), lk(20, 'pass')])).toMatchObject({ rail: 3, label: 'O₂ 1/2', next: 'O₂ round 2' });
    expect(prepOf([...cond, st('o2_treatment', 30), st('o2_treatment', 45)], [lk(20, 'pass')])).toMatchObject({ rail: 4, next: 'Start methane' });
  });
  it('ignores a leak pass from before the condition pass', () => {
    expect(prepOf([st('chamber_load', 0), st('condition_check', 15, 'R', 'pass')], [lk(10, 'pass')]).rail).toBe(2);
  });
});

describe('machinePrep', () => {
  const base = { since: at(0), batch: null, checklist_done: [], prep: null } as unknown as Machine;
  it('is null for running and free machines', () => {
    expect(machinePrep({ ...base, state: 'operational' }, [], T0)).toBeNull();
    expect(machinePrep({ ...base, state: 'available' }, [], T0)).toBeNull();
  });
  it('flags a stall after 30 min of no signature, but not a machine waiting to be cleaned', () => {
    const m = { ...base, state: 'available', prep: { stages: [st('chamber_load', 0)], leak_tests: [] } } as Machine;
    expect(machinePrep(m, [], T0 + 20 * 60_000)?.stalled).toBe(false);
    expect(machinePrep(m, [], T0 + 31 * 60_000)).toMatchObject({ stalled: true, label: 'Prep 2/3' });
    expect(machinePrep({ ...base, state: 'prep_needed' }, [], T0 + 600 * 60_000)?.stalled).toBe(false);
  });
  it('counts cleaning steps without the SOP duplicates', () => {
    const steps = [{ step_no: 1, title: 'Wipe chamber' }, { step_no: 2, title: 'Vent' }, { step_no: 3, title: 'Condition check' }];
    expect(machinePrep({ ...base, state: 'cleaning', checklist_done: [1] }, steps, T0)?.label).toBe('Cleaning 1/2');
  });
  it('keeps only the loaded batch\'s rows', () => {
    const m = { ...base, state: 'loaded', batch: { id: 'b1' }, prep: { stages: [{ ...st('chamber_load', 0), batch_id: 'b2' }], leak_tests: [] } } as unknown as Machine;
    expect(machinePrep(m, [], T0)?.label).toBe('Prep 1/3');
  });
});

describe('relay text', () => {
  it('reads like the brief', () => {
    expect(relayText(prepOf([], []), T0)).toBe('Prep 1/3 · Next: Chamber load');
    expect(relayText(prepOf([st('chamber_load', -12)], []), T0)).toBe('Prep 2/3 · Next: Condition check · Last: Rajesh 12m ago');
    expect(agoShort(at(-180), T0)).toBe('3h ago'); expect(agoShort(at(-4 * 1440), T0)).toBe('4d ago');
  });
});

describe('shift activity', () => {
  it('starts the shift at 08:00 or 20:00 IST', () => {
    expect(new Date(shiftStart(Date.parse('2026-12-21T10:00:00Z'))).toISOString()).toBe('2026-12-21T02:30:00.000Z');   // 15:30 IST → 08:00 IST
    expect(new Date(shiftStart(Date.parse('2026-12-21T20:00:00Z'))).toISOString()).toBe('2026-12-21T14:30:00.000Z');   // 01:30 IST → 20:00 IST the day before
    expect(new Date(shiftStart(Date.parse('2026-12-21T15:00:00Z'))).toISOString()).toBe('2026-12-21T14:30:00.000Z');   // 20:30 IST
  });
  it('groups signed tasks by operator, busiest first, within the shift', () => {
    const ms = [{ code: 'PE01', prep: { stages: [st('chamber_load', 0), st('condition_check', 5, 'Rajesh', 'pass')], leak_tests: [lk(10, 'pass')] }, cycle: null },
      { code: 'PE02', prep: null, cycle: { stages: [st('o2_treatment', -500)], leak_tests: [] } }] as unknown as Machine[];
    const rows = byOperator(snapshotActivity(ms, T0 - 60_000));
    expect(rows.map((r) => [r.by, r.items.length])).toEqual([['Rajesh', 2], ['Asha', 1]]);
    expect(rows[0].items[0]).toMatchObject({ code: 'PE01', what: 'Condition check Pass' });
  });
});

describe('picker line and cleaning signers', () => {
  it('shows pieces · ct · when, and only new places', () => {
    const b = { total_pieces: 34, weight_now: 297.69, total_weight: 1, cycles_done: 1, last_cycle: { end_at: at(-4 * 1440), machine: 'PE01' }, route: { at: 'lab', steps: [{ dept: 'polish', back_at: at(-60) }] } } as never;
    expect(pickerLine(b, 'PE01', T0)).toBe('34 pcs · 297.69 ct · 4d ago · polished');
    expect(pickerLine({ ...(b as object), route: null, last_cycle: { end_at: at(-60), machine: 'PE07' } } as never, 'PE01', T0)).toBe('34 pcs · 297.69 ct · 1h ago · last on PE07');
  });
  it('names the cleaning signers newest first', () => {
    const people = [{ id: 'a', name: 'Rajesh' }, { id: 'b', name: 'Asha' }, { id: 'c', name: 'Vik' }];
    expect(cleaningSigners([], people)).toBeNull();
    expect(cleaningSigners([{ done_by: 'a', done_at: at(0) }, { done_by: 'b', done_at: at(5) }, { done_by: 'c', done_at: at(1) }, { done_by: 'a', done_at: at(2) }], people))
      .toEqual({ by: 'Asha, Rajesh +1', at: at(5) });
  });
});

describe('End cycle relay (postOf)', () => {
  const shut = at(0);
  it('walks post-leak → chamber open → back-side clean → result, left off at the shut down', () => {
    expect(postOf({ shutdown_at: shut, stages: [], leak_tests: [] })).toMatchObject({ rail: 2, label: 'Post-cycle 0/3', next: 'Post-leak test', last: { what: 'Shut down', at: shut } });
    const post: LeakRow = { ...lk(10, 'pass', 'Asha'), phase: 'post' };
    expect(postOf({ shutdown_at: shut, stages: [], leak_tests: [post] })).toMatchObject({ rail: 2, next: 'Chamber open photo', last: { by: 'Asha', what: 'Post-leak Pass' } });
    expect(postOf({ shutdown_at: shut, stages: [st('chamber_open', 20)], leak_tests: [post] })).toMatchObject({ rail: 3, label: 'Post-cycle 2/3', next: 'Back-side cleaning', last: { what: 'Chamber open' } });
    expect(postOf({ shutdown_at: shut, stages: [st('chamber_open', 20), st('backside_clean', 30)], leak_tests: [post] })).toMatchObject({ rail: 4, next: 'Result entry' });
  });
  it('ignores the pre-growth rows of the cycle', () => {
    expect(postOf({ shutdown_at: shut, stages: [st('chamber_load', -900)], leak_tests: [lk(-800, 'pass')] }).last?.what).toBe('Shut down');
  });
});

describe('cleaning next step and left-off names', () => {
  it('names the first cleaning step not signed yet', () => {
    const steps = [{ step_no: 1, title: 'Wipe chamber' }, { step_no: 2, title: 'Pre-leak check' }, { step_no: 3, title: 'Clean viewport' }];
    const m = { state: 'cleaning', since: at(0), batch: null, prep: null, checklist_done: [1] } as unknown as Machine;
    expect(machinePrep(m, steps, T0)?.next).toBe('Clean viewport');
  });
  it('carries what was signed last', () => {
    expect(prepOf([st('chamber_load', 0), st('condition_check', 5, 'Asha', 'fail')], []).last).toMatchObject({ by: 'Asha', what: 'Condition check Fail' });
  });
});
