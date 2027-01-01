// Estimated Lot Height (owner 31-12-2026), the Run Timeline's phases and the Admin's defect types (0208).
import { afterEach, describe, expect, it } from 'vitest';
import { checkRemark, cycleDefects, DEFAULT_DEFECTS, headKey, ISSUES, offeredIssues, remarkIssues, setDefectTypes } from '../src/lib/runInsight';
import { estimateHeight, hm, lastRate, type RateRun } from '../src/lib/runEstimate';
import { hourZero, phases, runDays, stats, uptime } from '../src/lib/runTimeline';
import type { SignalEvent } from '../src/lib/runSignal';

const ist = (s: string) => new Date(`${s}+05:30`).toISOString();
const t = (s: string) => Date.parse(ist(s));
const run = (id: string, start: string, x: Partial<RateRun> = {}): RateRun => ({ id, status: 'completed', start_at: ist(start), run_hours: 100, avg_growth_rate: 5.6, net_height: 0.56, avg_batch_height: 3.2, cycle_no: 1, ...x });

describe('estimated lot height', () => {
  const cycle = { id: 'now', start_at: ist('2026-12-29T09:00:00') };
  const runs = [run('now', '2026-12-29T09:00:00', { status: 'running' }), run('b', '2026-12-20T09:00:00'), run('a', '2026-12-10T09:00:00', { avg_growth_rate: 4 })];
  it('start height + growth hours × the last completed cycle’s rate', () => {
    const e = estimateHeight({ startMm: 4.21, growthH: 62.45, runs, cycle })!;
    expect([e.mm.toFixed(2), e.rate, e.run.id]).toEqual(['4.56', 5.6, 'b']);
    expect(hm(62.45)).toBe('62h 27m');
  });
  it('a cycle without start / end height, hours or a believable rate is passed over', () => {
    const bad = [run('x', '2026-12-28T00:00:00', { avg_batch_height: null }), run('y', '2026-12-27T00:00:00', { net_height: null }), run('z', '2026-12-26T00:00:00', { run_hours: 0 }),
      run('w', '2026-12-25T00:00:00', { avg_growth_rate: 1975 }), run('v', '2026-12-24T00:00:00', { status: 'running' }), ...runs];
    expect(lastRate(bad, cycle)?.run.id).toBe('b');
  });
  it('no valid earlier cycle: no estimate, never a default rate', () => {
    expect(estimateHeight({ startMm: 4, growthH: 10, runs: [runs[0]], cycle })).toBeNull();
    expect(estimateHeight({ startMm: null, growthH: 10, runs, cycle })).toBeNull();
  });
});

describe('timeline', () => {
  const ev = (kind: SignalEvent['kind'], key: string, at: string): SignalEvent => ({ kind, key, at: ist(at), end: ist(at), from: null, to: null, peak: null, raw: null });
  const events = [ev('chamber', 'closed', '2026-12-29T07:00:00'), ev('plasma', 'on', '2026-12-29T08:00:00'), ev('growth', 'on', '2026-12-29T10:00:00'), ev('plasma', 'off_trip', '2026-12-30T10:00:00'), ev('plasma', 'on', '2026-12-30T11:00:00'), ev('growth', 'on', '2026-12-30T11:00:00')];
  const startAt = ist('2026-12-29T10:00:00');
  it('pumpdown, treatment, growth and the trip gap from hour 0', () => {
    const zero = hourZero(startAt, events); expect(zero).toBe(t('2026-12-29T07:00:00'));
    const p = phases({ from: zero, to: t('2026-12-30T12:00:00'), events, segments: [], startAt });
    expect(p.map((x) => [x.kind, (x.to - x.from) / 3_600_000])).toEqual([['pumpdown', 1], ['treatment', 2], ['growth', 24], ['idle', 1], ['growth', 1]]);
    expect(uptime(p)).toMatchObject({ growth: 25, treatment: 2, idle: 1, pct: 93 });
  });
  it('without a log: the methane segments, the gaps idle', () => {
    const segments = [{ start_at: startAt, end_at: ist('2026-12-29T20:00:00') }, { start_at: ist('2026-12-29T22:00:00'), end_at: null }];
    expect(phases({ from: t('2026-12-29T10:00:00'), to: t('2026-12-30T00:00:00'), events: [], segments, startAt }).map((x) => x.kind)).toEqual(['growth', 'idle', 'growth']);
  });
  it('one pill per IST date; numbers of a range', () => {
    expect(runDays(t('2026-12-29T23:00:00'), t('2026-12-31T01:00:00')).map((d) => d.key)).toEqual(['2026-12-29', '2026-12-30', '2026-12-31']);
    expect(stats([])).toBeNull(); expect(stats([100, 110])).toMatchObject({ avg: 105, lo: 100, hi: 110 });
  });
});

describe('defect types (0208)', () => {
  afterEach(() => { setDefectTypes(DEFAULT_DEFECTS); });
  const renamed = [...DEFAULT_DEFECTS.filter((d) => d.key !== 'crack'), { key: 'crack', family: 'crack', label: 'Crack', serious: true, sort_order: 40, active: false, replaced_by: 'd_2' },
    { key: 'd_2', family: 'crack', label: 'Cracks', serious: true, sort_order: 40, active: true, replaced_by: null },
    { key: 'd_3', family: 'd_3', label: 'Edge pit', serious: false, sort_order: 90, active: true, replaced_by: null },
    { key: 'd_4', family: 'd_4', label: 'Gone', serious: false, sort_order: 95, active: false, replaced_by: null }];
  it('a renamed type is offered under its new name and old remarks follow it', () => {
    expect(setDefectTypes(renamed)).toBe(true);
    expect(offeredIssues().map((i) => i.label)).toContain('Cracks');
    expect(offeredIssues().map((i) => i.label)).not.toContain('Gone');
    expect(ISSUES.find((i) => i.key === 'crack')?.label).toBe('Crack');   // a saved report keeps its words
    expect(headKey('crack')).toBe('d_2');
    expect(remarkIssues('1 pcs crack · broken one').map((x) => [x.label, x.pcs])).toEqual([['Cracks', 1]]);
  });
  it('a type the Admin added is written and read back', () => {
    setDefectTypes(renamed);
    const r = checkRemark({ ok: false, issues: { d_3: 2 }, events: [] });
    expect(r).toBe('2 pcs edge pit');
    expect(remarkIssues(r).map((x) => [x.key, x.pcs])).toEqual([['d_3', 2]]);
    expect(cycleDefects({ latest_defect: { defects: { d_3: 1 }, events: [], note: null } }).routine).toEqual(['Edge pit']);
  });
  it('the built-in words read as before', () => expect(remarkIssues('5 pcs over heat & 2 pcs moved, rim seen').map((x) => x.label)).toEqual(['Over heat', 'Pieces moved', 'Poly / rim']));
  it('an empty answer never wipes the list', () => { expect(setDefectTypes([])).toBe(false); expect(ISSUES).toHaveLength(8); });
});
