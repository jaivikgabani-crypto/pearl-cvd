import { describe, expect, it } from 'vitest';
import { usedHours, usePct } from '../src/lib/machineUse';

const H = 3_600_000; const from = 1000 * H, to = 1100 * H;
describe('dashboard Use % (0149)', () => {
  it('clips a cycle to the period', () => { expect(usedHours([{ start: from - 50 * H, end: from + 10 * H }], from, to)).toBe(10); expect(usedHours([{ start: to - 5 * H, end: null }], from, to)).toBe(5); });
  it('a cycle over the whole period and beyond is 100 %', () => { expect(usePct([{ start: from - 99 * H, end: to + 99 * H }], from, to)).toBe(100); });
  it('overlapping cycles count once: never over 100 % (PE01 was 172 %)', () => {
    expect(usePct([{ start: from, end: to }, { start: from + 10 * H, end: to - 18 * H }], from, to)).toBe(100);
    expect(usedHours([{ start: from, end: from + 10 * H }, { start: from + 5 * H, end: from + 20 * H }, { start: from + 30 * H, end: from + 31 * H }], from, to)).toBe(21);
  });
  it('outside the period, no start or an empty period is 0', () => { expect(usePct([{ start: from - 9 * H, end: from - H }, { start: null, end: to }], from, to)).toBe(0); expect(usePct([{ start: from, end: to }], to, to)).toBe(0); });
});
