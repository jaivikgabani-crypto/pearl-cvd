import { describe, expect, it } from 'vitest';
import { lastCycleNo, nextCycleNo } from '../src/lib/floor';

describe('nextCycleNo', () => {
  it('new batch starts cycle 1', () => expect(nextCycleNo({ cycles_done: 0, last_cycle: null })).toBe(1));
  it('counts cycles when rows are complete', () => expect(nextCycleNo({ cycles_done: 3, last_cycle: { cycle_no: 3 } as never })).toBe(4));
  it('backlog batch (P1084: 1 row, cycle 5) continues at 6', () => expect(nextCycleNo({ cycles_done: 1, last_cycle: { cycle_no: 5 } as never })).toBe(6));
  it('no batch', () => expect(nextCycleNo(null)).toBe(1));
});

describe('lastCycleNo (the cycle it has finished, not how many rows we hold)', () => {
  it('backlog batch: 1 row, cycle 5 → after cycle 5', () => expect(lastCycleNo({ cycles_done: 1, last_cycle: { cycle_no: 5 } as never })).toBe(5));
  it('complete rows, new batch, no batch', () => { expect(lastCycleNo({ cycles_done: 3, last_cycle: { cycle_no: 3 } as never })).toBe(3); expect(lastCycleNo({ cycles_done: 0, last_cycle: null })).toBe(0); expect(lastCycleNo(null)).toBe(0); });
});
