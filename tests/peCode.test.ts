import { describe, expect, it } from 'vitest';
import { batchCode, blockCode, chocolateCode, codeSearch, finalCode, harvestedSeedCode, normCode, originBreakdown, packetCode, rosterFit, seedCode, sizeKey, sortRoster, splitShortcut, type Roster } from '../src/lib/peCode';

describe('Pearl Exim codes', () => {
  it('builds the self-decoding codes', () => {
    expect(batchCode('PE4', 'DEC01-26', { cycle: 2 })).toBe('PE04 · DEC 01 · C2');
    expect(batchCode('PE04', 'DEC01-26', { mixed: true, trial: true })).toBe('PE04 · DEC 01 · MIX · TR');
    expect(chocolateCode('PE04', 'DEC01-26', { cycle: 1 })).toBe('CH · PE04-DEC01 · C1');
    expect(chocolateCode('PE04', 'DEC01-26', { trial: true })).toBe('CH · PE04-DEC01 · TR');
    expect(packetCode('PE04', 'DEC01-26', { cycle: 2, split: 'A' })).toBe('PK · PE04-DEC01 · C2-A');
    expect(packetCode('PE04', 'DEC01-26', { trial: true })).toBe('PK · PE04-DEC01 · TR');
    expect(blockCode('PE04', 'DEC01-26', 7)).toBe('B · PE04-DEC01 · 07');
    expect(finalCode('PE04', 'PE04/DEC01-26')).toBe('FIN · PE04-DEC01');
    expect(seedCode(10.2, 'S123')).toBe('S10-0123');
    expect(harvestedSeedCode(20, 'PE04', 'DEC01-26', 3)).toBe('SR20 · PE04-DEC01 · 03');
  });
  it('normalises searches', () => {
    expect(normCode('PE04 · Dec 01')).toBe(normCode('pe4 dec1'));
    expect(codeSearch('pe4 dec1', ['PE04 · DEC 01 · C2'])).toBe(true);
    expect(codeSearch('pe4dec1', ['PE04 · DEC 01'])).toBe(true);
    expect(codeSearch('pe5 dec1', ['PE04 · DEC 01'])).toBe(false);
    expect(splitShortcut('ch pe4')).toEqual({ tag: 'ch', rest: 'pe4' });
    expect(codeSearch('ch pe4', ['CH · PE04-DEC01'], ['ch'])).toBe(true);
    expect(codeSearch('pk pe4', ['CH · PE04-DEC01'], ['ch'])).toBe(false);
    expect(codeSearch('tr', ['PE04 · DEC 01 · TR'], ['tr'])).toBe(true);
  });
  it('sorts the roster: recommended first, never hides', () => {
    const r: Roster[] = [
      { id: '1', code: 'L02', name: 'Sahajanand', caps: { 'Same Ht Facing': '10x10', Separate: 'all' }, note: null },
      { id: '2', code: 'L03', name: 'Gravitas', caps: { Slice: 'all', 'Same Ht Facing': 'all' }, note: null },
      { id: '3', code: 'L04', name: 'IR', caps: { Separate: 'all' }, note: null }];
    expect(sizeKey(20, 20)).toBe('20x20');
    expect(rosterFit(r[0], ['Same Ht Facing'], ['20x20']).fit).toBe('no');
    expect(sortRoster(r, ['Slice'], []).map((x) => x.r.code)).toEqual(['L03', 'L02', 'L04']);
    expect(sortRoster(r, ['Separate', 'Same Ht Facing'], ['20x20']).map((x) => [x.r.code, x.fit])).toEqual([['L02', 'part'], ['L03', 'part'], ['L04', 'part']]);
  });
  it('tells where the pieces came from', () => {
    expect(originBreakdown([...Array(6)].map(() => ({ machine: 'PE25', run: 'MAY02-26' })).concat([...Array(12)].map(() => ({ machine: 'PE23', run: 'AUG01-26' })))))
      .toBe('12 pcs from PE23 · Aug · 6 pcs from PE25 · May');
  });
});
