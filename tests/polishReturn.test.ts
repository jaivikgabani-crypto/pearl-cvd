import { describe, expect, it } from 'vitest';
import { returnAvgHeight } from '../src/lib/polishReturn';

describe('returnAvgHeight', () => {
  it('averages the heights the polish person entered, skipping held / empty ones', () => {
    const r = returnAvgHeight([{ height: 4.4 }, { height: 4.5 }, { height: null }, { height: 0 }, {}]);
    expect(r.n).toBe(2); expect(r.avg).toBeCloseTo(4.45); expect(r.min).toBe(4.4); expect(r.max).toBe(4.5);
  });
  it('is empty when nothing was measured', () => { expect(returnAvgHeight([])).toEqual({ avg: null, min: null, max: null, n: 0 }); });
});
