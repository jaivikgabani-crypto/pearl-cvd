import { describe, expect, it } from 'vitest';
import { parseRun, runValue } from '../src/components/RunPicker';

describe('run name picker', () => {
  it('reads the standard form and loose typings', () => {
    expect(parseRun('NOV02-26')).toEqual({ mon: 10, no: 2, yy: 26 });
    expect(parseRun('nov 2 2026')).toEqual({ mon: 10, no: 2, yy: 26 });
    expect(parseRun('May01-26')).toEqual({ mon: 4, no: 1, yy: 26 });
  });
  it('rejects free text', () => {
    expect(parseRun('Main Run')).toBeNull();
    expect(parseRun('')).toBeNull();
    expect(parseRun('XYZ01-26')).toBeNull();
  });
  it('writes the stored form', () => {
    expect(runValue({ mon: 0, no: 3, yy: 27 })).toBe('JAN03-27');
    expect(runValue(parseRun('sep 12 26')!)).toBe('SEP12-26');
  });
});
