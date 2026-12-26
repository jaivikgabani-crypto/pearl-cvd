import { describe, expect, it } from 'vitest';
import { pageStarts } from '@/lib/print';

// the iPhone PDF of the maintenance report cut a machine's entry through a line (owner 26-12-2026)
describe('pageStarts: where a tall sheet is cut into pages', () => {
  it('one page stays one page', () => { expect(pageStarts(900, 1000, [[100, 880]])).toEqual([0]); expect(pageStarts(1000, 1000, [])).toEqual([0]); });
  it('nothing to keep whole: full pages', () => { expect(pageStarts(2500, 1000, [])).toEqual([0, 1000, 2000]); });
  it('an entry across the edge moves whole to the next page', () => { expect(pageStarts(1500, 1000, [[100, 800], [800, 1200], [1200, 1450]])).toEqual([0, 800]); });
  it('moving one entry up can meet another one: that one moves too', () => { expect(pageStarts(1500, 1000, [[900, 1100], [700, 950]])).toEqual([0, 700]); });
  it('the signatures go to the next page together', () => { expect(pageStarts(1040, 1000, [[960, 1040]])).toEqual([0, 960]); });
  it('an entry longer than a page is cut between its rows, never in a row', () => {
    const rows = Array.from({ length: 30 }, (_, i) => [50 + i * 70, 120 + i * 70] as [number, number]); const cuts = pageStarts(2150, 1000, [[50, 2150], ...rows]);
    expect(cuts.length).toBe(3); for (const c of cuts.slice(1)) expect(rows.some(([a]) => a === c)).toBe(true);
  });
  it('every page has something on it and no page is longer than the paper', () => {
    const blocks = Array.from({ length: 40 }, (_, i) => [i * 133, i * 133 + 131] as [number, number]); const s = pageStarts(40 * 133, 1000, blocks);
    s.forEach((top, i) => { const end = s[i + 1] ?? 40 * 133; expect(end).toBeGreaterThan(top); expect(end - top).toBeLessThanOrEqual(1000); });
  });
});
