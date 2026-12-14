// Running data analysis (owner 14-12-2026): plain-language notes from one run's readings and the machine's earlier cycles.
import { describe, expect, it } from 'vitest';
import { analyse } from '../src/lib/runAnalysis';

const at = (h: number) => new Date(Date.UTC(2026, 11, 14, 0, 0) + h * 3_600_000).toISOString();
const rd = (h: number, temp: number, power: number) => ({ taken_at: at(h), record_type: 'hourly', temp, power, chamber: 120, plenum: 50, h2: 500, moly_temp: 900 });

describe('analyse', () => {
  it('flags a gap, a big change and slow growth; says what stayed steady', () => {
    const cyc = { id: 'c', status: 'completed', run_hours: 100, avg_growth_rate: 8, start_at: at(0), end_at: at(100) };
    const old = [10, 10.4, 9.6].map((r, i) => ({ id: `o${i}`, status: 'completed', run_hours: 100, avg_growth_rate: r }));
    const notes = analyse([rd(0, 900, 5000), rd(1, 900, 5000), rd(4, 960, 5000), rd(5, 961, 5000)], cyc, [cyc, ...old]).map((n) => `${n.tone}: ${n.text}`);
    expect(notes.some((t) => t.startsWith('warn: Growth 8.00') && t.includes('20% below'))).toBe(true);
    expect(notes.some((t) => t.startsWith('warn: 1 gap') && t.includes('3.0 h'))).toBe(true);
    expect(notes.some((t) => t.includes('Steady') && t.includes('Power') && t.includes('Chamber'))).toBe(true);
    expect(notes.some((t) => t.includes('Biggest changes: Temp 900 → 960'))).toBe(true);
  });
  it('a running cycle with one reading', () => {
    const cyc = { id: 'c', status: 'running', run_hours: null, avg_growth_rate: null, start_at: at(0), end_at: null };
    const notes = analyse([rd(0, 900, 5000)], cyc, [cyc]).map((n) => n.text);
    expect(notes[0]).toMatch(/known when the cycle ends/);
    expect(notes.at(-1)).toMatch(/Only one reading/);
  });
});
