import { describe, expect, it } from 'vitest';
import { type Batch, canContinue } from '../src/lib/floor';


// Sentry PEARL-CVD-H (20-12-2026): /batches → Same-batch continuation crashed "Cannot read properties of null (reading 'length')":
// a batch mirrored from Kodllin has no cell list (cells: null) and the picker read x.cells.length.
const batch = (over: Partial<Batch> = {}) => ({ id: 'b1', cycles_done: 1, last_cycle: { cycle_no: 1, is_final: false }, final: null, route: null,
  cells: [{ cell_no: 1 }], ...over }) as unknown as Batch;
describe('same-batch continuation list', () => {
  it('a batch back in the lab after a cycle can continue', () => { expect(canContinue(batch())).toBe(true); });
  it('a batch without a cell list (Kodllin mirror) is not offered', () => { expect(canContinue(batch({ cells: null as unknown as Batch['cells'] }))).toBe(false); });
  it('a batch with no pieces left is not offered', () => { expect(canContinue(batch({ cells: [] }))).toBe(false); });
});
