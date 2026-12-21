import { describe, expect, it } from 'vitest';
import { byShift, currentShift, onShift, pickerPeople } from '../src/lib/shift';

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

describe('"Who are you?" by shift (shared phone)', () => {
  const people = [{ name: 'Asha', shift: 'day' as const }, { name: 'Bimal', shift: 'night' as const }, { name: 'Chetan', shift: 'both' as const },
    { name: 'Dev', shift: 'off' as const }, { name: 'Esha', shift: null }];
  it('shows only the current shift (both and unset count, leave and the other shift do not)', () => {
    const r = pickerPeople(people, 'night');
    expect(r.list.map((p) => p.name)).toEqual(['Bimal', 'Chetan', 'Esha']);
    expect(r.hidden).toBe(2); expect(r.fallback).toBe(false);
  });
  it('Show all staff lists everyone, current shift first, leave last', () => {
    expect(pickerPeople(people, 'night', { showAll: true }).list.map((p) => p.name)).toEqual(['Bimal', 'Chetan', 'Esha', 'Asha', 'Dev']);
  });
  it('search looks through all staff', () => {
    expect(pickerPeople(people, 'night', { q: 'as' }).list.map((p) => p.name)).toEqual(['Asha']);
    expect(pickerPeople(people, 'day', { q: 'dev' }).list.map((p) => p.name)).toEqual(['Dev']);
  });
  it('nobody on this shift: everyone shows by itself', () => {
    const r = pickerPeople([{ name: 'A', shift: 'day' as const }, { name: 'B', shift: 'off' as const }], 'night');
    expect(r.fallback).toBe(true); expect(r.list.map((p) => p.name)).toEqual(['A', 'B']);
  });
});
