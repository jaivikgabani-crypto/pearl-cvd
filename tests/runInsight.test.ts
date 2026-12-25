import { describe, expect, it } from 'vitest';
import { goodRate, logging, paramRows, pieceHealth, projection, remarkIssues, usualBand, usualGrowth, verdict, type Reading } from '../src/lib/runInsight';

const r = (h: number, v: Partial<Reading>): Reading => ({ id: `r${h}`, taken_at: new Date(Date.UTC(2026, 11, 10) + h * 3_600_000).toISOString(), ...v });

describe('remarkIssues', () => {
  it('reads the floor remarks as written', () => {
    expect(remarkIssues('5 pcs dots & 2 pcs crack').map((i) => [i.key, i.pcs])).toEqual([['dots', 5], ['crack', 2]]);
    expect(remarkIssues("3 pc's inclusion")).toEqual([{ key: 'inclusion', label: 'Inclusion', pcs: 3 }]);
    expect(remarkIssues('pcs move')[0]).toMatchObject({ key: 'move', pcs: null });
    expect(remarkIssues('15pcs orignal Dots')[0]).toMatchObject({ label: 'Dots (from seed)', pcs: 15 });
    expect(remarkIssues('pcs ok')).toEqual([]);
    expect(remarkIssues('size 10*10')).toEqual([]);
  });
});

describe('pieceHealth + verdict', () => {
  it('flags dots that keep growing and any crack', () => {
    const run = [r(0, { remark: '2 pcs dots' }), r(4, { remark: '5 pcs dots' })];
    expect(pieceHealth(run)[0]).toMatchObject({ key: 'dots', first: 2, last: 5, growing: true });
    expect(verdict({ running: true, lastGapH: 1, rows: [], health: pieceHealth(run), rp: 0 }).level).toBe('watch');
    expect(verdict({ running: true, lastGapH: 1, rows: [], health: pieceHealth([r(0, { remark: '1 pc crack' })]), rp: 0 }).level).toBe('problem');
    expect(verdict({ running: true, lastGapH: 1, rows: [], health: [], rp: 0 }).level).toBe('good');
    expect(verdict({ running: true, lastGapH: 9, rows: [], health: [], rp: 0 }).reasons[0]).toMatch(/No reading for 9 h/);
  });
});

describe('paramRows', () => {
  it('compares now with this machine\'s usual band', () => {
    const hist = [900, 905, 910, 915, 920, 925, 930].map((t, i) => r(i, { temp: t }));
    const run = [r(0, { temp: 910 }), r(2, { temp: 912 }), r(4, { temp: 960 })];
    const row = paramRows(run, hist).find((x) => x.key === 'temp')!;
    expect(row).toMatchObject({ now: 960, start: 910, lo: 910, hi: 960, changes: 1, out: 'high' });
    expect(usualBand([1, 2, 3])).toBeNull();
  });
});

describe('logging + projection', () => {
  it('finds the longest gap and the fields never written', () => {
    const run = [r(1, { power: 5000 }), r(9, { power: 5000 })];
    const l = logging(run, r(0, {}).taken_at, new Date(r(10, {}).taken_at).getTime());
    expect(l.longestGapH).toBe(8); expect(l.count).toBe(2); expect(l.missing).toContain('Piece temp');
  });
  it('projects from the machine\'s own runs', () => {
    const p = projection({ hours: 100, startIso: r(0, {}).taken_at, pastHours: [180, 200, 220], pastRates: [6, 7, 8], startHeight: 2 });
    expect(p.typical).toBe(200); expect(p.rate).toBe(7); expect(p.grown).toBeCloseTo(0.7); expect(p.pct).toBe(50); expect(p.heightEnd).toBeCloseTo(3.4);
  });
});

describe('usual growth of a machine (25-12-2026: 1975.8 µm/h on the screen)', () => {
  const c = (avg_growth_rate: number | string | null, run_hours: number | string | null = 150) => ({ avg_growth_rate, run_hours });
  it('leaves out short cycles, impossible growth and unknown hours', () => {
    expect([c(9.4), c('9.4', '10'), c(230.77, 3.99), c(82.1, 86), c(9, 9.9), c(9, null), c(0), c(-3), c(null)].map(goodRate)).toEqual([9.4, 9.4, null, null, null, null, null, null, null]);
    expect(goodRate(c(40))).toBe(40); expect(goodRate(c(40.01))).toBeNull();
  });
  it('is the middle one of the newest 10 that count, not the average', () => {
    expect(usualGrowth([c(9853, 2), c(8), c(10), c(9), c(35)])).toEqual({ rate: 9.5, n: 4 });
    expect(usualGrowth([...Array(10).fill(c(8)), ...Array(9).fill(c(20))])).toEqual({ rate: 8, n: 10 });
  });
  it('says nothing with fewer than 3', () => { expect(usualGrowth([c(8), c(9), c(1975, 4)])).toBeNull(); expect(usualGrowth([])).toBeNull(); });
});

describe('Pieces check remark', () => {
  it('writes a remark the run page reads back the same way', async () => {
    const { checkRemark, remarkEvents } = await import('../src/lib/runInsight');
    const text = checkRemark({ ok: false, issues: { dots: 5, crack: 1, cloud: 2 }, events: ['plasma'], note: 'top left' })!;
    expect(text).toBe('5 pcs dots · 2 pcs cloud · 1 pcs crack · plasma unstable · top left');
    expect(remarkIssues(text).map((i) => [i.key, i.pcs])).toEqual([['dots', 5], ['cloud', 2], ['crack', 1]]);
    expect(remarkEvents(text).map((e) => e.key)).toEqual(['plasma']);
    expect(checkRemark({ ok: true, issues: {}, events: [], note: '' })).toBe('pcs ok');
    expect(checkRemark({ ok: false, issues: {}, events: [], note: '' })).toBeNull();
  });
});

describe('plans and defect reports', () => {
  it('reads a plan and a defect report like the floor wrote them', async () => {
    const { planText, reportAsReading } = await import('../src/lib/runInsight');
    expect(planText('shut_after', 12, '2026-12-14T08:00:00Z')).toMatch(/^Shut after 12 h \(around 15 Dec, 1:30 am\)$/i);
    expect(planText('continue')).toBe('Continue running');
    expect(planText(null)).toBeNull();
    const r = reportAsReading({ id: 'd1', at: '2026-12-14T08:00:00Z', defects: { dots: 3, crack: 1 }, events: ['arc'], note: 'corner pcs', person_id: 'p1', plan: 'shut_now' });
    expect(r.remark).toBe('3 pcs dots · 1 pcs crack · arcing · corner pcs');
    expect(pieceHealth([r]).map((h) => [h.key, h.last, h.serious])).toEqual([['dots', 3, false], ['crack', 1, true]]);
  });
});
