import { describe, expect, it } from 'vitest';
import { batchName, nameMatch } from '../src/lib/batchName';

describe('batch name: machine · run (owner 10-12-2026)', () => {
  it('joins machine and run, drops a machine prefix inside the run', () => {
    expect(batchName('PE09', 'MAY-01-26')).toBe('PE09 · MAY-01-26');
    expect(batchName('PE20', 'PE20 / R123')).toBe('PE20 · R123');
    expect(batchName('PE09', null)).toBe('PE09');
    expect(batchName(null, 'DEC01-26')).toBe('DEC01-26');
    expect(batchName(null, null)).toBe('');
  });
  it('finds a batch the way people say it', () => {
    const n = batchName('PE09', 'MAY-01-26');
    expect(nameMatch('P09 May', n)).toBe(true);
    expect(nameMatch('p9 may', n)).toBe(true);
    expect(nameMatch('PE09 may 0126', n)).toBe(true);
    expect(nameMatch('P11 May', n)).toBe(false);
    expect(nameMatch('P09 sep', n)).toBe(false);
  });
});
