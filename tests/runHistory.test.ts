import { describe, expect, it } from 'vitest';
import { nextCycleNo } from '@/lib/floor';
import { type Candidate, cyclesText, hoursText, life, ranges, type StoryCycle, why } from '@/lib/runHistory';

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
  it('unknown hours are counted, never guessed', () => { const L = life([c(1, { hours: null }), c(2)]); expect([L.hours, L.unknownHours]).toEqual([100, 1]); });
  it('nothing recorded', () => expect(life(null)).toMatchObject({ rows: [], last: 0, count: 0, hours: 0, missing: [], h: null, w: null }));
  it('short words', () => { expect(ranges([5, 1, 2, 3])).toBe('1–3, 5'); expect(cyclesText([2])).toBe('cycle 2'); expect(cyclesText([1, 2])).toBe('cycles 1–2'); expect(hoursText(1234.6)).toBe('1,235 h'); expect(hoursText(null)).toBe('—'); });
  it('says why a batch is offered', () => {
    const x = { same_run: true, same_machine: true, fits: true, pieces: 36 } as Candidate;
    expect(why(x, 36)).toEqual({ t: 'same machine and run · same 36 pieces', strong: true });
    expect(why({ ...x, same_machine: false, fits: false }, 30)).toEqual({ t: 'same run name, other machine · cycle numbers overlap', strong: false });
  });
  it('the first cycle here goes on from the linked one; own cycles win', () => {
    expect(nextCycleNo({ cycles_done: 0, last_cycle: null, history_last: 3 })).toBe(4);
    expect(nextCycleNo({ cycles_done: 1, last_cycle: { cycle_no: 4 } as never, history_last: 7 })).toBe(5);
  });
});
