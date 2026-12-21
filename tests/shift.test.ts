import { describe, expect, it } from 'vitest';
import { byShift, currentShift, onShift } from '../src/lib/shift';

describe('shift roster', () => {
  it('Day is 08:00–20:00 IST, Night 20:00–08:00 IST', () => {
    expect(currentShift(new Date('2026-12-21T02:29:00Z'))).toBe('night');   // 07:59 IST
    expect(currentShift(new Date('2026-12-21T02:30:00Z'))).toBe('day');     // 08:00 IST
    expect(currentShift(new Date('2026-12-21T14:29:00Z'))).toBe('day');     // 19:59 IST
    expect(currentShift(new Date('2026-12-21T14:30:00Z'))).toBe('night');   // 20:00 IST
  });
  it('both / unset count for every shift; off never', () => {
    expect(onShift({ shift: 'both' }, 'night')).toBe(true);
    expect(onShift({}, 'day')).toBe(true);
    expect(onShift({ shift: 'off' }, 'day')).toBe(false);
  });
  it('sorts the current shift first and leave last', () => {
    const l = [{ n: 'a', shift: 'off' as const }, { n: 'b', shift: 'night' as const }, { n: 'c', shift: 'day' as const }, { n: 'd', shift: 'both' as const }];
    expect(byShift(l, 'day').map((x) => x.n)).toEqual(['c', 'd', 'b', 'a']);
  });
});
