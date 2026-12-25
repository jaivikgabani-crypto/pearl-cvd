import { describe, expect, it } from 'vitest';
import { nextCycleNo } from '@/lib/floor';
import { fromIstInput, istInput } from '@/lib/maintenance';
import { bench, type BenchRow, type Candidate, cyclesText, emptySheet, hoursText, life, nextSheet, ranges, sheetPayload, sheetProblem, sheetRow, type StoryCycle, why } from '@/lib/runHistory';

let k = 0;
const c = (no: number, o: Partial<StoryCycle> = {}): StoryCycle => ({ id: `c${++k}`, batch_id: 'b', batch_no: 'P1', no, era: 'kodllin', machine: 'PE24', run: 'DEC04-26', start: `2026-0${Math.min(no, 9)}-01T00:00:00Z`, end: null, running: false, final: false, hours: 100,
  pcs: 16, h_in: null, h_out: null, w_in: null, w_out: null, chocolate: null, out: null, ...o });

describe('whole history of a run', () => {
  it('puts three systems in one order, adds up hours and says what is missing', () => {
    const L = life([c(5, { era: 'live', hours: 20.4, running: true }), c(1), c(2, { hours: 150 }), c(4, { era: 'sheet', hours: 155 })]);
    expect(L.rows.map((r) => (r.kind === 'gap' ? `gap ${r.from}-${r.to}` : `${r.c.no} ${r.sum}`))).toEqual(['1 100', '2 250', 'gap 3-3', '4 405', '5 425.4']);
    expect([L.last, L.count, L.hours, L.missing]).toEqual([5, 4, 425.4, [3]]);
    expect(L.eras.map((e) => [e.era, e.nos, e.hours])).toEqual([['kodllin', [1, 2], 250], ['sheet', [4], 155], ['live', [5], 20.4]]);
  });
  it('a batch that starts at cycle 4 misses 1 to 3', () => { const L = life([c(4)]); expect(L.missing).toEqual([1, 2, 3]); expect(L.rows[0]).toEqual({ kind: 'gap', from: 1, to: 3 }); });
  it('the same cycle number in two batches counts its hours once', () => {
    const L = life([c(1, { hours: 100 }), c(1, { hours: 120 }), c(2, { hours: 50 })]);
    expect([L.hours, L.count]).toEqual([170, 2]); expect(L.rows.filter((r) => r.kind === 'cycle' && r.twin)).toHaveLength(2);
  });
  it('growth, speed and weight gain; the entering weight falls back to the last known weight', () => {
    const L = life([c(1, { hours: 200, h_in: 0.4, h_out: 1.6, w_out: 71.4 }), c(2, { hours: 100, h_in: 1.6, h_out: 2.7, w_out: 118.9 }), c(3, { h_in: 2.7, running: true })]);
    const [a, b, d] = L.rows.map((r) => (r.kind === 'cycle' ? [r.grown, r.rate, r.gain] : []));
    expect(a).toEqual([1.2, 6, null]); expect(b).toEqual([1.1, 11, 47.5]); expect(d).toEqual([null, null, null]);
    expect(L.h).toEqual([0.4, 2.7]); expect(L.w).toEqual([71.4, 118.9]);
  });
  it('mm grown adds up each cycle, so facing between two cycles does not hide any (PE01/P00270: +6.20)', () => {
    const L = life([c(1, { h_in: 0.42, h_out: 0.61 }), c(2, { h_in: 0.61, h_out: 1.92 }), c(3, { h_in: 1.91, h_out: 4.81 }), c(4, { h_in: 3.33, h_out: 5.13 })]); expect(L.grown).toEqual({ mm: 6.2, known: 4, of: 4 });
    expect(life([c(1, { h_in: 0.4, h_out: 1.6 }), c(2), c(4, { h_in: 1.6, h_out: 2 }), c(5, { h_in: 2, running: true })]).grown).toEqual({ mm: 1.6, known: 2, of: 4 });   // cycle 2 has no heights, 3 is not recorded, 5 is growing
    expect(life([c(1, { hours: 50, h_in: 1, h_out: 2 }), c(1, { h_in: 1, h_out: 2.4 })]).grown).toEqual({ mm: 1.4, known: 1, of: 1 }); expect(life([c(1)]).grown).toBeNull();
  });
  it('unknown hours are counted, never guessed', () => { const L = life([c(1, { hours: null }), c(2)]); expect([L.hours, L.unknownHours]).toEqual([100, 1]); });
  it('nothing recorded', () => expect(life(null)).toMatchObject({ rows: [], last: 0, count: 0, hours: 0, missing: [], h: null, w: null, grown: null }));
  it('short words', () => { expect(ranges([5, 1, 2, 3])).toBe('1–3, 5'); expect(cyclesText([2])).toBe('cycle 2'); expect(cyclesText([1, 2])).toBe('cycles 1–2'); expect(hoursText(1234.6)).toBe('1,235 h'); expect(hoursText(null)).toBe('—'); });
  it('says why a batch is offered', () => {
    const x = { same_run: true, same_machine: true, fits: true, pieces: 36 } as Candidate;
    expect(why(x, 36)).toEqual({ t: 'same machine and run · also 36 pieces', strong: true });
    expect(why({ ...x, same_machine: false, fits: false }, 30)).toEqual({ t: 'same run name, other machine · cycle numbers overlap', strong: false });
  });
  it('pieces say more than the count or the name', () => { const x = { same_run: false, same_machine: false, fits: true, pieces: 30 } as Candidate; expect(why({ ...x, same: 28, line: 28 }, 28)).toEqual({ t: '28 of 28 the same pieces', strong: true }); expect(why({ ...x, same_run: true, same_machine: true, same: 0, line: 10 }, 28).strong).toBe(false); });
  it('the first cycle here goes on from the linked one; own cycles win', () => {
    expect(nextCycleNo({ cycles_done: 0, last_cycle: null, history_last: 3 })).toBe(4);
    expect(nextCycleNo({ cycles_done: 1, last_cycle: { cycle_no: 4 } as never, history_last: 7 })).toBe(5);
  });
});

describe('cycles from the paper sheet', () => {
  const now = Date.parse('2026-12-24T00:00:00Z'); const r = (o = {}) => emptySheet(3, { start: '2026-11-10T08:00', end: '2026-11-17T20:00', ...o });
  const around = [{ no: 2, start: '2026-11-01T00:00:00Z', end: '2026-11-08T00:00:00Z' }, { no: 5, start: '2026-12-01T00:00:00Z', end: null }];
  it('run hours follow the times until somebody types them', () => {
    expect(nextSheet(emptySheet(3, { start: '2026-11-10T08:00' }), { end: '2026-11-17T20:30' })).toEqual({ end: '2026-11-17T20:30', hours: '180.5' });
    expect(nextSheet(emptySheet(3, { start: '2026-11-10T08:00', own: true, hours: '170' }), { end: '2026-11-17T20:30' })).toEqual({ end: '2026-11-17T20:30' });
  });
  it('says what does not fit', () => {
    const p = (o = {}) => sheetProblem(r(o), around, fromIstInput, now);
    expect(p()).toBeNull(); expect(p({ start: '' })).toMatch(/enter the start/); expect(p({ end: '2026-11-09T08:00' })).toMatch(/ends before it starts/); expect(p({ hours: '300' })).toMatch(/do not fit between/);
    expect(p({ start: '2026-12-30T08:00', end: '' })).toMatch(/in the future/); expect(p({ hOut: 'abc' })).toMatch(/check the height/);
    expect(p({ start: '2026-11-05T08:00' })).toMatch(/cycle 2 ran from 1 Nov 26 to 8 Nov 26/); expect(p({ end: '2026-12-05T08:00' })).toMatch(/cycle 5 ran from 1 Dec 26\./);
  });
  it('sends IST times as they are on the sheet, empty boxes as unknown', () => {
    expect(sheetPayload(r({ hours: '180', hIn: '2.6', note: ' page 4 ' }), fromIstInput)).toEqual({ no: 3, run_no: null, start_at: '2026-11-10T02:30:00.000Z', end_at: '2026-11-17T14:30:00.000Z', start_day: false, end_day: false, hours: 180, pieces: null, h_in: 2.6, h_out: null, w_in: null, w_out: null, note: 'page 4' });
    expect(sheetRow(c(3, { era: 'sheet', start: '2026-11-10T02:30:00Z', hours: 155, h_out: 3.7 }), istInput)).toMatchObject({ no: 3, start: '2026-11-10T08:00', hours: '155', own: true, hOut: '3.7', hIn: '' });
  });
});
describe('migration workbench', () => {
  const row = (o: Partial<BenchRow>) => ({ batch_no: 'P1', machine: 'PE01', now: null, run: 'NOV01-26', code: null, live: true, late: true, missing: [], links: [], start: '2026-11-10T20:00:00Z', tab: 'linked', ...o }) as BenchRow;
  const rows = [row({ missing: [1, 2], tab: 'todo' }), row({ machine: 'PE02', now: 'PE09' }), row({ late: false, live: false, tab: 'archived', start: '2025-01-01T00:00:00Z', code: 'GBI/0318' })];
  it('counts batches in work that began before this app', () => { const b = bench(rows); expect([b.done, b.total, b.missing, b.machines]).toEqual([1, 2, 2, ['PE01', 'PE02', 'PE09']]); });
  it('filters by machine (now too), factory date and text; the counter does not move', () => {
    expect(bench(rows, { machine: 'PE09' }).by.linked).toHaveLength(1); expect(bench(rows, { machine: 'PE09' }).by.todo).toHaveLength(0);
    expect(bench(rows, { from: '2026-11-11' }).by.todo).toHaveLength(1); expect(bench(rows, { to: '2026-11-10' }).by).toMatchObject({ todo: [], linked: [] }); expect(bench(rows, { q: 'gbi/0318' }).by.archived).toHaveLength(1); expect(bench(rows, { q: 'zz' }).total).toBe(2);
  });
});
