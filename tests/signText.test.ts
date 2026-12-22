import { describe, expect, it } from 'vitest';
import { signText } from '../src/lib/prepFlow';
import { bareRun } from '../src/lib/batchName';

describe('sign button text never truncates at 390 px', () => {
  it('keeps short names, drops long ones to "Sign · PIN"', () => {
    expect(signText({ label: 'Chamber load' })).toBe('Sign Chamber load · PIN');
    expect(signText({ label: 'Condition & particle check', short: 'Condition check' })).toBe('Sign Condition check · PIN');
    expect(signText({ label: 'Condition & particle check' })).toBe('Sign · PIN');
    expect(signText({ label: 'O₂ treatment · round 1' })).toBe('Sign · PIN');
  });
});

describe('bareRun', () => {
  it('drops the machine codes in front of a run, never the month', () => {
    expect(bareRun('PE01/DEC04-26')).toBe('DEC04-26');
    expect(bareRun('PE14 / PE17 / Nov01-26')).toBe('Nov01-26');
    expect(bareRun('DEC04-26')).toBe('DEC04-26');
    expect(bareRun(null)).toBeNull();
  });
});
