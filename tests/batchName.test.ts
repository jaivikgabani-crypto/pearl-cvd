import { describe, expect, it } from 'vitest';
import { batchName, batchTag, nameMatch, runLabel } from '../src/lib/batchName';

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
  it('joins machine and run', () => {
    expect(batchName('PE09', 'MAY-01-26')).toBe('PE09 / May 01 ’26');
    expect(batchName('PE09', null)).toBe('PE09');
    expect(batchName(null, 'DEC01-26')).toBe('Dec 01 ’26');
    expect(batchName(null, null)).toBe('');
    expect(batchName('PE17', 'PE14/Nov01-26')).toBe('PE17 / PE14 Nov 01 ’26');   // started on PE14, now on PE17
  });
  it('finds a batch the way people say it', () => {
    const n = batchName('PE09', 'MAY-01-26');
    expect(nameMatch('P09 May', n)).toBe(true);
    expect(nameMatch('p9 may', n)).toBe(true);
    expect(nameMatch('PE09 may 0126', n)).toBe(true);
    expect(nameMatch('P11 May', n)).toBe(false);
    expect(nameMatch('P09 sep', n)).toBe(false);
    expect(nameMatch('P09 september', batchName('PE09', 'SEP-03-26'))).toBe(true);
  });
  it('a batch keeps its first machine + run; the machine it is on now goes in front', () => {
    const b = { ident_machine: 'PE01', ident_run: 'MAY01-26' };
    expect(batchTag(b)).toEqual({ machine: 'PE01', run: 'MAY01-26' });
    expect(batchTag(b, 'PE01')).toEqual({ machine: 'PE01', run: 'MAY01-26' });
    expect(batchTag(b, 'PE07')).toEqual({ machine: 'PE07', run: 'PE01/MAY01-26' });
    expect(batchTag({ ident_run: null }, 'PE07')).toBeNull();
  });
});
