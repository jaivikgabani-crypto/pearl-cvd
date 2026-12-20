import { describe, expect, it } from 'vitest';
import { baseline, colourMix, heatOf, leaderboard, reactorAlerts, reactorKw, whatsappText, type CycleRow } from '../src/lib/command';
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
    expect(heatOf(ms[1], a)).toBe('red'); expect(heatOf(ms[2], a)).toBe('amber');
    expect(heatOf(mach('PE09', { last_reading: { id: 'x', taken_at: ago(1), record_type: 'hourly' } as never }), a)).toBe('green');
  });
  it('leaderboard: ct/hr, utilisation, turnaround, kWh/ct and ₹/ct; trial runs left out', () => {
    const rows = [cyc('2', 'PE25', 10), cyc('1', 'PE25', 730), cyc('3', 'PE25', 20, { batch_id: 'trial' })];
    const b = leaderboard(rows, (id) => id, { days: 30, tariff: 8, now, skip: new Set(['trial']) });
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ code: 'PE25', runs: 1, ctHr: 0.05, kwhCt: 200, rsCt: 1600, turnH: 620 });
    expect(b[0].util).toBeCloseTo((100 / 720) * 100);
  });
  it('baseline = the last 10 runs, the run itself left out', () => {
    const rows = Array.from({ length: 12 }, (_, i) => cyc(String(i), 'PE01', i, { avg_growth_rate: i }));
    expect(baseline(rows, 'PE01', '0')).toBe(5.5);
  });
  it('colour mix and WhatsApp summary', () => {
    expect(colourMix([{ weight: 2, color_id: 'w' }, { weight: 1, color_id: 'b' }, { weight: 1, color_id: null }], [{ id: 'w', code: 'WHITE' }, { id: 'b', code: 'BROWN' }])).toEqual({ def: 2, brown: 1, other: 1 });
    expect(whatsappText({ machine: 'PE01', run: 'DEC01-26', cycle: 2, hours: 100, umH: 11, base: 10, ctHr: 0.05, gain: 5, spread: 0.3, pieces: 24 })).toContain('Growth: 11.0 µm/h (last 10 avg 10.0)');
  });
});
