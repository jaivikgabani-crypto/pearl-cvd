import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { batchKey, fromMachine, parseRunCode, peGuess, peName, type PeInfo, runCode, seedSize, batchCode, blockCode, chocolateCode, codeSearch, finalCode, harvestedSeedCode, normCode, originBreakdown, packetCode, rosterFit, seedCode, sizeKey, sortRoster, splitShortcut, type Roster } from '../src/lib/peCode';

beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-23T06:00:00Z') }); }); afterAll(() => { vi.useRealTimers(); });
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
  it('a moved run is found by current/origin, by either machine alone, and in any spelling (owner 27-12-2026)', () => {
    for (const t of ['PE20/PE22 · MAY 03 · C2', 'CH · PE20/PE22-MAY03 · C2']) for (const q of ['PE20/PE22-MAY03', 'PE20-MAY03', 'PE22-MAY03', 'pe22 may 3', 'PE20/PE22 · MAY 03']) expect(codeSearch(q, [t]), `${q} in ${t}`).toBe(true);
    expect(codeSearch('PE21-MAY03', ['PE20/PE22 · MAY 03'])).toBe(false);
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

describe('locked rules (owner 23-12-2026)', () => {
  it('a moved batch, chocolate and packet say current/origin (owner 27-12-2026); its blocks keep the first machine', () => {
    expect(batchCode('PE24', 'PE27/JUL01-26', { cycle: 6 })).toBe('PE24/PE27 · JUL 01 · C6'); expect(batchCode(null, 'PE27/JUL01-26')).toBe('PE27 · JUL 01');
    expect(chocolateCode('PE24', 'PE27/JUL01-26', { cycle: 6 })).toBe('CH · PE24/PE27-JUL01 · C6'); expect(packetCode('PE24', 'PE27/JUL01-26', { cycle: 6 })).toBe('PK · PE24/PE27-JUL01 · C6');
    expect(blockCode('PE24', 'PE27/JUL01-26', 7)).toBe('B · PE27-JUL01 · 07'); expect(finalCode('PE24', 'PE27/JUL01-26')).toBe('FIN · PE27-JUL01'); expect(harvestedSeedCode(10, 'PE24', 'PE27/JUL01-26', 3)).toBe('SR10 · PE27-JUL01 · 03');
    // as the server says it: machine = the first one, now_machine = the one it is on
    const moved = { no: 'X', machine: 'PE26', now_machine: 'PE25', run: 'OCT01-26', cycle: 5 } as const;
    expect(peName({ kind: 'batch', ...moved })).toBe('PE25/PE26 · OCT 01 · C5'); expect(peName({ kind: 'chocolate', ...moved })).toBe('CH · PE25/PE26-OCT01 · C5'); expect(peName({ kind: 'packet', ...moved })).toBe('PK · PE25/PE26-OCT01 · C5');
    expect(peName({ kind: 'block', ...moved, cell: 4 })).toBe('B · PE26-OCT01 · 04');
    expect(peName({ kind: 'batch', ...moved, now_machine: null })).toBe('PE26 · OCT 01 · C5'); expect(peName({ kind: 'batch', ...moved, now_machine: 'PE26' })).toBe('PE26 · OCT 01 · C5');
  });
  it('a trial run TR01-26 is a run, not a machine', () => {
    expect(batchCode('PE12', 'TR01-26', { cycle: 1, trial: true })).toBe('PE12 · TR01 · C1 · TR'); expect(batchCode('PE13', 'PE12/TR01-26')).toBe('PE13/PE12 · TR01'); expect(fromMachine('PE13', 'PE12/TR01-26')).toBe('PE12');
  });
  it('the first machine in one token, for what is named by it', () => {
    expect(batchKey('PE12', 'PE12-NOV01-26')).toBe('PE12-NOV01');
    expect(batchKey('PE07', 'PE09/PE02/Jun03-26')).toBe('PE09-JUN03');   // several: the first one
  });
  it('reads every run name in the data the way 0158 pe_run_parts does', () => {
    const t: [string, string | null, string, string | null][] = [['PE27/JUL01-26', 'PE27', 'JUL01', '26'], ['JULY-01-26', null, 'JUL01', '26'], ['NOV-26-02', null, 'NOV02', '26'], ['PE05/P00352', 'PE05', 'P00352', null],
      ['PE28-PE02/SEP01-26', 'PE28', 'SEP01', '26'], ['MAY 01-26', null, 'MAY01', '26'], ['MAY01-26 CYCLE4', null, 'MAY01', '26'], ['SEPT 3', null, 'SEP03', null], ['EXP', null, 'EXP', null], ['P1002', null, 'P1002', null],
      ['PE10/ APR01-26', 'PE10', 'APR01', '26'], ['PE20 / R123', 'PE20', 'R123', null], ['JAN01-27', null, 'JAN01', '27'], ['TR01-26', null, 'TR01', '26'], ['PE12/TR01-26', 'PE12', 'TR01', '26'], ['PE26 OCT01-26', 'PE26', 'OCT01', '26']];
    for (const [run, origin, key, yy] of t) expect(parseRunCode(run), run).toEqual({ origin, key, yy });
  });
  it('adds the year only when it is not this one (factory time)', () => {
    expect(runCode('JAN01-27')).toBe('JAN01-27'); expect(batchCode('PE04', 'JAN01-27')).toBe('PE04 · JAN 01-27'); expect(runCode('DEC01-26')).toBe('DEC01');
    vi.setSystemTime(new Date('2026-12-31T19:00:00Z'));   // 00:30 on 1 January in Surat
    expect(runCode('DEC01-26')).toBe('DEC01-26'); expect(runCode('JAN01-27')).toBe('JAN01'); vi.setSystemTime(new Date('2026-12-23T06:00:00Z'));
  });
  it('a seed is 08 / 10 / 20 and keeps its whole serial', () => {
    expect([18.7, 8.89, 17.35, 7.6, 10.2, 0, null].map(seedSize)).toEqual([20, 8, 20, 8, 10, null, null]);
    expect(seedCode(10, 'S20140')).toBe('S10-20140'); expect(seedCode(8, 123)).toBe('S08-0123');
  });
  const p = (x: Partial<PeInfo> & Pick<PeInfo, 'kind'>) => peName({ no: 'X', ...x });
  it('names every kind; plates of one block stay apart', () => {
    const b = { machine: 'PE05', run: 'P00352', cell: 25 };
    expect(p({ kind: 'block', ...b })).toBe('B · PE05-P00352 · 25'); expect(p({ kind: 'block', ...b, child: '2' })).toBe('B · PE05-P00352 · 25/2'); expect(p({ kind: 'block', ...b, child: '2/1' })).toBe('B · PE05-P00352 · 25/2/1');
    expect(p({ kind: 'block', ...b, final: true })).toBe('FIN · PE05-P00352');
    expect(p({ kind: 'packet', machine: 'PE04', run: 'DEC01-26', cycle: 2, split_seq: 1 })).toBe('PK · PE04-DEC01 · C2-B');
    expect(p({ kind: 'seed', harvested: true, size: 10, machine: 'PE04', run: 'DEC01-26', cell: 3 })).toBe('SR10 · PE04-DEC01 · 03');
    expect(p({ kind: 'batch', machine: 'PE04', run: 'DEC01-26', cycle: 2, mixed: true, trial: true })).toBe('PE04 · DEC 01 · C2 · MIX · TR');
  });
  it('nothing known → null, so the old number is shown', () => {
    expect(p({ kind: 'block', serial: 'B3462' })).toBeNull(); expect(p({ kind: 'chocolate' })).toBeNull(); expect(p({ kind: 'packet' })).toBeNull();
    expect(p({ kind: 'seed', size: 15, no: '201226/15/15/x' })).toBeNull(); expect(p({ kind: 'seed', serial: 'S20299' })).toBeNull();
  });
  it('a list row alone gives a name before the server answers', () => {
    expect(peName(peGuess('CH_1062', { machine: 'PE24', run: 'PE27/JUL01-26' }))).toBe('CH · PE24/PE27-JUL01'); expect(peName(peGuess('B22095', {}))).toBeNull();
    expect(peName(peGuess('S20140', { size: 9.6 }))).toBe('S10-20140');
    expect(peGuess('P1080', { kind: 'batch', machine: 'PE27', run: 'JUL01-26', on: 'PE24' })?.now_machine).toBe('PE24');
  });
  it('B · is a prefix, B3462 stays a number', () => {
    expect(splitShortcut('B · PE04-DEC01 · 07')).toEqual({ tag: 'b', rest: 'pe04-dec01 · 07' }); expect(splitShortcut('B3462').tag).toBeNull();
  });
});
