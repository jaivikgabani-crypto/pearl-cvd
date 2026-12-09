import { describe, expect, it } from 'vitest';
import { change, interpret, machineTime, workSummary, type Insights, type Period } from '../src/lib/insights';

const P = (o: Partial<Period> = {}): Period => ({ cycles: 10, final_cycles: 1, net_weight: 100, growth_rate: 6, mkb: 2, cycle_hours: 300, laser_jobs: 4, laser_in: 50, laser_out: 45,
  laser_hours: 30, polish_jobs: 2, polish_hours: 30, issued_pieces: 0, issued_weight: 0, purchased_ct: 0, machine_hours: { operational: 800, cleaning: 100, down: 100 }, machines: 10, ...o });
const D = (cur: Partial<Period>, prev: Partial<Period> = {}, w: Partial<Insights['waiting']> = {}): Insights => ({ days: 7, server_time: '', periods: { cur: P(cur), prev: P(prev) },
  waiting: { to_start: { n: 0, avg_h: null, max_h: null }, idle: { n: 0, avg_h: null, max_h: null }, at_laser: { n: 0, avg_h: null, max_h: null }, at_polish: { n: 0, avg_h: null, max_h: null },
    finished: { n: 0, avg_h: null, max_h: null }, hold: { n: 0 }, ...w }, team: [{ name: 'Gopal', role: 'supervisor', total: 5, last_at: '', kinds: { 'reading.add': 5 } }] });

describe('owner insights', () => {
  it('compares with the period before', () => {
    expect(change(110, 100)).toBeCloseTo(10); expect(change(5, 0)).toBeNull();
    expect(interpret(D({ net_weight: 70 }))[0].title).toBe('Output down 30%');
    expect(interpret(D({ net_weight: 130 })).some((f) => f.title === 'Output up 30%' && f.tone === 'good')).toBe(true);
  });
  it('machine time: share growing and the output the idle time cost', () => {
    const t = machineTime(P()); expect(t.share('running')).toBeCloseTo(80);
    const f = interpret(D({ machine_hours: { operational: 500, loaded: 300, cleaning: 200 } })).find((x) => x.title.startsWith('Machines grew'))!;
    expect(f.title).toBe('Machines grew 50% of the time'); expect(f.tone).toBe('bad');
    expect(f.detail).toContain('waiting to be loaded or started (30%'); expect(f.detail).toContain('about 100 ct');   // 100 ct / 500 h × 500 h not growing
  });
  it('flags machines loaded but not started, worst first', () => {
    const f = interpret(D({}, {}, { to_start: { n: 2, avg_h: 3, max_h: 5, items: ['PE02', 'PE11'] } }));
    expect(f[0].title).toBe('2 machines loaded but not started'); expect(f[0].detail).toContain('PE02, PE11');
  });
  it('laser loss against before', () => {
    const f = interpret(D({ laser_in: 50, laser_out: 40 }, { laser_in: 50, laser_out: 46 })).find((x) => x.title.startsWith('Laser loss'))!;
    expect(f.title).toBe('Laser loss 20.0%'); expect(f.tone).toBe('bad'); expect(f.detail).toContain('8.0% the 7 days before');
  });
  it('work by person in words', () => {
    expect(workSummary({ 'reading.add': 12, 'laser.receive_separate': 2, 'laser.receive_facing': 1, 'cycle.end': 3 })).toBe('12 readings · 3 laser receipts · 3 cycles ended');
  });
});
