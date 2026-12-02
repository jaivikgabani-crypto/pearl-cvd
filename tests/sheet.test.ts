import { describe, expect, it } from 'vitest';
import { sheetTime } from '../src/lib/floor';

describe('sheetTime (reading time written on the running sheet)', () => {
  const now = new Date(2026, 11, 2, 8, 10);   // 2 Dec 2026 08:10 local
  it('earlier today', () => { expect(sheetTime('03:56', now)).toEqual(new Date(2026, 11, 2, 3, 56)); });
  it('later clock time → yesterday (night sheet entered in the morning)', () => { expect(sheetTime('23:40', now)).toEqual(new Date(2026, 11, 1, 23, 40)); });
  it('bad input', () => { expect(sheetTime('7.46', now)).toBeNull(); });
});
