import { describe, expect, it } from 'vitest';
import { jobName } from '../src/lib/batchName';

describe('jobName', () => {
  it('falls back to the job number, then "new"', () => {
    expect(jobName([], 'LJ-12')).toBe('LJ-12');
    expect(jobName(null, null)).toBe('new');
    expect(jobName([{ machine: null, run: null }], 'PJ-3')).toBe('PJ-3');
  });
  it('lists distinct batch names, at most two', () => {
    const a = { machine: 'PE04', run: 'P00347' }, b = { machine: 'PE05', run: 'P00348' }, c = { machine: 'PE06', run: 'P00349' };
    expect(jobName([a, a], 'X')).not.toContain('+');
    expect(jobName([a, b], 'X').split(' + ')).toHaveLength(2);
    expect(jobName([a, b, c], 'X')).toMatch(/\+1$/);
  });
});
