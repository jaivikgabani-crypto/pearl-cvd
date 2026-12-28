// "Only some now" (laser and polish): the typed range, how the picked numbers read, and the rows that are left in the table
import { describe, expect, it } from 'vitest';
import { lotOfCells, nowIn, emptyLot } from '../src/lib/laserLot';
import { parseRange, rangeText } from '../src/lib/pickRange';

describe('piece numbers as typed', () => {
  it('ranges and single numbers', () => {
    expect(parseRange('1-7')).toEqual([1, 2, 3, 4, 5, 6, 7]); expect(parseRange('1-5, 12')).toEqual([1, 2, 3, 4, 5, 12]);
    expect(parseRange('7 – 5 ; 6 9')).toEqual([5, 6, 7, 9]); expect(parseRange('12')).toEqual([12]);
  });
  it('anything else is refused, never half taken', () => { for (const t of ['', '  ', 'a', '1-7, x', '0', '1-', '-3', '1-2-3', '1000', '1.5']) expect(parseRange(t), t).toBeNull(); });
  it('reads back short', () => { expect(rangeText([3, 1, 2, 12, 4, 5])).toBe('1–5, 12'); expect(rangeText([8])).toBe('8'); expect(rangeText([])).toBe(''); });
});
describe('only the picked rows', () => {
  const list = lotOfCells([1, 2, 3].map((n) => ({ cell_no: n, before: 3, seed: false })));
  it('all, some, none', () => {
    expect(nowIn(emptyLot, list).map((p) => p.sr)).toEqual([1, 2, 3]); expect(nowIn({ ...emptyLot, some: ['c3', 'c1'] }, list).map((p) => p.sr)).toEqual([1, 3]); expect(nowIn({ ...emptyLot, some: [] }, list)).toEqual([]);
  });
});
