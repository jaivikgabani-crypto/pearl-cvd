import { describe, expect, it } from 'vitest';
import { type Batch, runSeq, runTaken, suggestRunNo } from '../src/lib/floor';

const dec = new Date('2026-12-21T06:00:00Z');
const b = (id: string, ident_machine: string | null, ident_run: string | null): Batch => ({ id, batch_no: id, ident_machine, ident_run } as unknown as Batch);

describe('run counter = max + 1 (0146)', () => {
  it('reads the run no. of this month on this machine only', () => {
    expect(runSeq('PE19', 'DEC02-26', dec)).toBe(2);
    expect(runSeq('PE19', 'PE19/DEC03-26', dec)).toBe(3);
    expect(runSeq('PE19', 'DEC 4-2026', dec)).toBe(4);
    expect(runSeq('PE17', 'PE14/DEC01-26', dec)).toBeNull();   // a run carried in from another machine
    expect(runSeq('PE19', 'NOV05-26', dec)).toBeNull();
    expect(runSeq('PE19', null, dec)).toBeNull();
  });
  it('suggests max + 1', () => { expect(suggestRunNo('PE19', 2, dec)).toBe('PE19/DEC03-26'); });
});

describe('duplicate machine + run guard (0146)', () => {
  const floor = { batches: [b('a', 'PE17', 'OCT01-26'), b('c', 'PE17', 'PE14/NOV01-26')], machines: [] };
  it('finds another batch with the same name, spaces and dashes ignored', () => {
    expect(runTaken(floor, 'PE17', 'OCT01-26', 'x')?.id).toBe('a');
    expect(runTaken(floor, 'PE17', 'PE17/OCT 01-26', 'x')?.id).toBe('a');
    expect(runTaken(floor, 'PE17', 'OCT02-26', 'x')).toBeNull();
  });
  it('never flags the batch itself (cycle 2+ keeps its own name)', () => { expect(runTaken(floor, 'PE17', 'OCT01-26', 'a')).toBeNull(); });
  it('uses the first machine of a prefixed run', () => {
    expect(runTaken(floor, 'PE17', 'NOV01-26', 'x')).toBeNull();
    expect(runTaken(floor, 'PE20', 'PE14/NOV01-26', 'x')?.id).toBe('c');
  });
});
