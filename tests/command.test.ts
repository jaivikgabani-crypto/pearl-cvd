import { describe, expect, it } from 'vitest';
import { alertSummary, alertWhere, colourMix, leaderboard, reactorAlerts, reactorKw, type CycleRow } from '../src/lib/command';
import type { Machine } from '../src/lib/floor';

const H = 3_600_000; const now = Date.parse('2026-12-20T06:00:00Z'); const ago = (h: number) => new Date(now - h * H).toISOString();
const mach = (code: string, o: Partial<Machine> = {}) => ({ id: code, code, state: 'operational', since: ago(50), down_reason: null, last_reading: null,
  cycle: { id: `c${code}`, start_at: ago(40), shutdown_at: null }, batch: null, ...o }) as unknown as Machine;
const cyc = (id: string, m: string, endH: number, o: Partial<CycleRow> = {}): CycleRow => ({ id, machine_id: m, batch_id: `b${id}`, start_at: ago(endH + 100), end_at: ago(endH),
  run_hours: 100, avg_growth_rate: 10, net_weight: 5, weight_entering: null, output_weight: null, ...o });

describe('command center (owner 20-12-2026)', () => {
  it('rates reactors 6 / 10 / 12 kW', () => { expect([reactorKw('PE01'), reactorKw('PE03'), reactorKw('PE25'), reactorKw('PE07')]).toEqual([6, 6, 10, 12]); });
  it('raises reading gap, RP%, defect, idle, overdue and handover alerts, red first', () => {
    const ms = [mach('PE01', { last_reading: { id: 'r', taken_at: ago(7), record_type: 'hourly', power: 5000, ref_power: 300 } as never }),
      mach('PE02', { cycle: { id: 'c', start_at: ago(10), shutdown_at: null, latest_defect: { at: ago(1), defects: { crack: 2 }, events: [], note: null } } as never,
        last_reading: { id: 'r2', taken_at: ago(1), record_type: 'hourly' } as never }),
      mach('PE03', { state: 'prep_needed', since: ago(5), cycle: null })];
    const a = reactorAlerts(ms, now, { laser: [{ id: 'j', issued_at: ago(50), name: 'LJ1' }], handovers: [{ id: 'h', sent_at: ago(4), ref_no: 'T1', to: 'Ravi', kind: 'transfer' }] });
    expect(a.map((x) => x.key)).toEqual(['PE01-rp', 'PE02-def', 'Laser-j', 'PE01-gap', 'PE03-idle', 'h-h']);
    // desk tiles (owner 21-12-2026): what each level holds and on how many reactors / other items
    const r = alertSummary(a, 'red'), am = alertSummary(a, 'amber');
    expect(r).toEqual({ n: 3, reactors: 2, others: 1, parts: '1 high RP · 1 defect · 1 overdue job' });
    expect(am).toEqual({ n: 3, reactors: 2, others: 1, parts: '1 reading gap · 1 idle · 1 handover' });
    expect(alertWhere(r)).toBe('2 reactors · 1 other'); expect(alertWhere({ reactors: 1, others: 0 })).toBe('1 reactor');
  });
  it('leaderboard: ct/hr, utilisation, turnaround, kWh/ct and ₹/ct; trial runs left out', () => {
    const rows = [cyc('2', 'PE25', 10), cyc('1', 'PE25', 730), cyc('3', 'PE25', 20, { batch_id: 'trial' })];
    const b = leaderboard(rows, (id) => id, { days: 30, tariff: 8, now, skip: new Set(['trial']) });
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ code: 'PE25', runs: 1, ctHr: 0.05, kwhCt: 200, rsCt: 1600, turnH: 620 });
    expect(b[0].util).toBeCloseTo((100 / 720) * 100);
  });
  it('leaderboard µm/h is the middle run, without short or impossible runs (owner 25-12-2026)', () => {
    const r = (id: string, end: number, rate: number | null, h = 100) => cyc(id, 'PE12', end, { avg_growth_rate: rate, run_hours: h });
    const um = (rows: CycleRow[]) => leaderboard(rows, (id) => id, { days: 30, tariff: 8, now })[0].umH;
    expect(um([r('1', 10, 9), r('2', 120, 10), r('3', 240, 26)])).toBe(10);   // the average was 15
    expect(um([r('1', 10, 9), r('2', 120, 11), r('3', 240, 38, 4), r('4', 300, 400), r('5', 420, null)])).toBe(10);   // 4 h, 400 µm/h and no value do not count
    expect(um([r('1', 10, 30, 5)])).toBeNull();
  });
  it('colour mix', () => {
    expect(colourMix([{ weight: 2, color_id: 'w' }, { weight: 1, color_id: 'b' }, { weight: 1, color_id: null }], [{ id: 'w', code: 'WHITE' }, { id: 'b', code: 'BROWN' }])).toEqual({ def: 2, brown: 1, other: 1 });
  });
});
