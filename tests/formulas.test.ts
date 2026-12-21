import { describe, expect, it } from 'vitest';
import { cycleMetrics, growthRate, mkb, runHours } from '../src/lib/formulas';

describe('growth formulas (must match Kodllin)', () => {
  it('BUILD_PROMPT fixture: net 1.60 mm / 209.55 h / max seed 8.51 → 7.64 µm/h, MKB 18.80', () => {
    expect(Math.round(growthRate(1.6, 209.55) * 100) / 100).toBe(7.64);
    expect(Math.round(mkb(1.6, 8.51) * 100) / 100).toBe(18.8);
  });
  it('full cycle reproduces the PE24 cycle-2 numbers', () => {
    const startAt = new Date('2026-09-01T10:00:00+05:30');
    const endAt = new Date(startAt.getTime() + 209.55 * 3_600_000);
    const m = cycleMetrics({
      startAt, endAt,
      cells: [{ start: 1.0, final: 2.5 }, { start: 1.0, final: 2.7 }, { start: 1.0, final: 2.6 }, { start: 1.0, final: null }],
      inputWidths: [8.2, 8.51, 7.9], weightEntering: 10.5, outputChocolateWeight: 31.25,
    });
    expect(m.runHours).toBe(209.55);
    expect(m.netHeight).toBe(1.6);
    expect(m.avgGrowthRate).toBe(7.64);
    expect(m.mkbPct).toBe(18.8);
    expect(m.maxGrowthRate).toBe(8.11);   // (2.7-1.0)*1000/209.55
    expect(m.minGrowthRate).toBe(7.16);   // (2.5-1.0)*1000/209.55
    expect(m.netWeight).toBe(20.75);
  });
  it('ignores empty / zero final heights in avg growth', () => {
    const t0 = new Date(0), t1 = new Date(10 * 3_600_000);
    const m = cycleMetrics({ startAt: t0, endAt: t1, cells: [{ start: 1, final: 0 }, { start: 1, final: 2 }], inputWidths: [10], weightEntering: 0, outputChocolateWeight: 0 });
    expect(m.avgGrowth).toBe(2);
    expect(m.avgBatchHeight).toBe(1);
  });
  it('averages start heights over the pieces with a final height, as the server (0109) does', () => {
    const t0 = new Date(0), t1 = new Date(100 * 3_600_000);
    const m = cycleMetrics({ startAt: t0, endAt: t1, cells: [{ start: 0.8, final: 2.4 }, { start: 1.2, final: 2.8 }, { start: 2.0, final: null }], inputWidths: [10], weightEntering: 0, outputChocolateWeight: 0 });
    expect(m.avgBatchHeight).toBe(1);
    expect(m.avgGrowth).toBe(2.6);
    expect(m.netHeight).toBe(1.6);
    expect(m.avgGrowthRate).toBe(16);
    expect(m.maxGrowthRate).toBe(18);   // (2.8-1.0)*1000/100
    expect(m.minGrowthRate).toBe(14);   // (2.4-1.0)*1000/100
  });
  it('no final heights yet: every start height counts', () => {
    const m = cycleMetrics({ startAt: new Date(0), endAt: new Date(3_600_000), cells: [{ start: 1, final: null }, { start: 2, final: null }], inputWidths: [], weightEntering: 0, outputChocolateWeight: 0 });
    expect(m.avgBatchHeight).toBe(1.5);
  });
  it('run hours rounded to 2 dp; zero hours gives zero rate', () => {
    expect(runHours(new Date(0), new Date(5_000_000))).toBe(1.39);
    expect(growthRate(1, 0)).toBe(0);
  });
});
