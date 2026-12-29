import { describe, expect, it } from 'vitest';
import { ctCheck, ctFor, ctValue, knownCt, lotKey } from '@/lib/enteringCt';

describe('entering ct for laser and polish (0194)', () => {
  it('refuses blank, zero, negative and words', () => {
    for (const s of ['', '  ', '0', '0.00', '-1', 'abc', '.', null, undefined]) expect(ctValue(s)).toBeNull();
    expect(ctValue('12.5')).toBe(12.5);
  });
  it('fills in only an exact weight', () => {
    const lot = { id: 'L', ct: 90, pcs: 4, part: 22.5 };
    expect(knownCt([{ weight: 10 }, { weight: 2.5 }])).toBe('12.5');
    expect(knownCt([{ weight: 10 }, { weight: null }])).toBe('');
    expect(knownCt([{ lot }, { lot }])).toBe('');   // part of a lot: an estimate
    expect(knownCt([{ lot }, { lot }, { lot }, { lot }])).toBe('90');
    expect(knownCt([{ weight: null }], 43.21)).toBe('43.21');
    expect(knownCt([])).toBe('');
  });
  it('drops a typed value when the pieces change', () => {
    const key = lotKey(['b', 'a']);
    expect(ctFor({ key, v: '7' }, lotKey(['a', 'b']), '')).toBe('7');
    expect(ctFor({ key, v: '7' }, lotKey(['a']), '')).toBe('');
  });
  it('warns over 5%', () => { expect(ctCheck('12', '10')).toMatch(/Calculated 10/); expect(ctCheck('10.2', '10')).toBeNull(); expect(ctCheck('12', '')).toBeNull(); });
});
