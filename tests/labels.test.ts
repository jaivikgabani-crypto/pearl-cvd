import { describe, expect, it } from 'vitest';
import { dimsText, qrPayload } from '../src/lib/labels';
import { normalizeScan } from '../src/lib/shortcode';

describe('label QR (50 × 30 mm)', () => {
  const it1 = { no: '221126/10/10/1.21-2.00/SC01/PS274_24', barcode: '1000003678', weight: 3.11, length: 9.8, width: 9.6, height: 1.46 };
  it('holds barcode, piece no, carat and size', () => {
    expect(qrPayload(it1)).toBe('PEARL|1000003678|221126/10/10/1.21-2.00/SC01/PS274_24|3.11ct|9.80x9.60x1.46mm');
    expect(dimsText(it1)).toBe('9.80 × 9.60 × 1.46');
  });
  it('a scanned QR opens the piece by its barcode; plain codes stay as they are', () => {
    expect(normalizeScan(qrPayload(it1))).toBe('1000003678');
    expect(normalizeScan(' B3462 ')).toBe('B3462');
  });
});
