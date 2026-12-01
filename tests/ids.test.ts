import { describe, expect, it } from 'vitest';
import { barcode, batchNo, chocolateNo, nextBlockNo, nextChildNo, sizeBandForHeight } from '../src/lib/ids';

describe('Kodllin-compatible numbering', () => {
  it('formats', () => {
    expect(batchNo('PE20', 330)).toBe('PE20/P00330');
    expect(chocolateNo(527)).toBe('CH_527');
    expect(barcode('block', 3462)).toBe('3000003462');
    expect(barcode('seed', 3683)).toBe('1000003683');
    expect(barcode('chocolate', 526)).toBe('5000000526');
  });
  it('next block fills gaps and ignores child plates / other batches', () => {
    const ex = ['PE18/P00272/B1', 'PE18/P00272/B2', 'PE18/P00272/B4', 'PE18/P00272/B2/1', 'PE18/P00273/B3'];
    expect(nextBlockNo('PE18/P00272', ex)).toBe('PE18/P00272/B3');
    expect(nextBlockNo('PE18/P00272', [...ex, 'PE18/P00272/B3'])).toBe('PE18/P00272/B5');
  });
  it('child plate numbering (real PE20 family)', () => {
    expect(nextChildNo('PE20/P00072/B64/2', [])).toBe('PE20/P00072/B64/2/1');
    expect(nextChildNo('PE20/P00072/B64/2', ['PE20/P00072/B64/2/1', 'PE20/P00072/B64/2/1/1'])).toBe('PE20/P00072/B64/2/2');
  });
  it('size band from height: 1.46 → 10/10/1.21-2.00', () => {
    const bands = [
      { label: '10/10/0.01-1.20', length: 10, width: 10, thicknessMin: 0.01, thicknessMax: 1.2 },
      { label: '10/10/1.21-2.00', length: 10, width: 10, thicknessMin: 1.21, thicknessMax: 2.0 },
      { label: '20/20/1.21-2.00', length: 20, width: 20, thicknessMin: 1.21, thicknessMax: 2.0 },
      { label: '15/15/1.0', length: 15, width: 15, thicknessMin: 1.0, thicknessMax: 1.0 },
    ];
    expect(sizeBandForHeight(1.46, bands)?.label).toBe('10/10/1.21-2.00');
    expect(sizeBandForHeight(1.46, bands, { length: 20, width: 20 })?.label).toBe('20/20/1.21-2.00');
    expect(sizeBandForHeight(9, bands)).toBeUndefined();
  });
});
