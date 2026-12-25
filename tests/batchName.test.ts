import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { batchName, batchTag, batchText, nameMatch, nowOn, runLabel } from '../src/lib/batchName';

beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-23T06:00:00Z') }); }); afterAll(() => { vi.useRealTimers(); });   // the year shows only when it is not this year
describe('batch name: machine / run (owner 10-12-2026)', () => {
  it('reads the run as month + day', () => {
    expect(runLabel('MAY-01-26')).toEqual({ name: 'May 01', year: '26' });
    expect(runLabel('AUG01-26')).toEqual({ name: 'Aug 01', year: '26' });
    expect(runLabel('PE22/MAY03-26')).toEqual({ name: 'May 03', year: '26', from: 'PE22' });
    expect(runLabel('PE22/MAY03-26', 'PE22')).toEqual({ name: 'May 03', year: '26' });
    expect(runLabel('PE16/PE25/JUL02-26', 'PE07')).toEqual({ name: 'Jul 02', year: '26', from: 'PE16' });
    expect(runLabel('SEPT 3')).toEqual({ name: 'Sep 03', year: null });
    expect(runLabel('PE20 / R123', 'PE20')).toEqual({ name: 'R123', year: null });
    expect(runLabel(null)).toBeNull();
  });
  it('joins machine and run: the Pearl Exim standard (owner 23-12-2026)', () => {
    expect(batchName('PE09', 'MAY-01-26')).toBe('PE09 · MAY 01');
    expect(batchName('PE09', null)).toBe('PE09');
    expect(batchName(null, 'DEC01-26')).toBe('DEC 01');
    expect(batchName(null, null)).toBe('');
    expect(batchName('PE17', 'PE14/Nov01-26')).toBe('PE17 · NOV 01 (from PE14)');   // started on PE14, now on PE17 (owner 25-12-2026)
    expect(nowOn('PE17', 'PE14/Nov01-26')).toBe('PE17');
    expect(nowOn('PE14', 'PE14/Nov01-26')).toBeNull(); expect(nowOn('PE14', 'Nov01-26')).toBeNull(); expect(nowOn('PE14', null)).toBeNull();
  });
  it('finds a batch the way people say it', () => {
    const n = batchText('PE09', 'MAY-01-26');
    for (const q of ['P09 May', 'p9 may', 'PE09 may 0126', 'PE09 · MAY 01', 'PE09 · MAY 01 · C6', 'CH · PE09-MAY01 · C6', 'B · PE09-MAY01 · 07/2']) expect(nameMatch(q, n), q).toBe(true);
    expect(nameMatch('P11 May', n)).toBe(false);
    expect(nameMatch('P09 sep', n)).toBe(false);
    expect(nameMatch('B · PE09-MAY02 · 07', n)).toBe(false);
    expect(nameMatch('P09 september', batchText('PE09', 'SEP-03-26'))).toBe(true);
    expect(nameMatch('PE17 nov', batchText('PE17', 'PE14/Nov01-26'))).toBe(true);   // also by the machine it is on now
  });
  it('a batch keeps its first machine + run; the machine it is on now goes in front', () => {
    const b = { ident_machine: 'PE01', ident_run: 'MAY01-26' };
    expect(batchTag(b)).toEqual({ machine: 'PE01', run: 'MAY01-26' });
    expect(batchTag(b, 'PE01')).toEqual({ machine: 'PE01', run: 'MAY01-26' });
    expect(batchTag(b, 'PE07')).toEqual({ machine: 'PE07', run: 'PE01/MAY01-26' });
    expect(batchTag({ ident_run: null }, 'PE07')).toBeNull();
  });
});
