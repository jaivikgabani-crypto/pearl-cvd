import { describe, expect, it } from 'vitest';
import { manifestLines, manifestQr, type ManifestRow } from '../src/lib/manifest';
import { normalizeScan, unwrapScanUrl } from '../src/lib/shortcode';

const row = (o: Partial<ManifestRow>): ManifestRow => ({
  id: 'x', sr: 20, kind: 'chocolate', code: 'CH · PE19-PE13/JUN01', machine: 'PE19', lot: 'PE13/JUN01-26', pcs: 28, ct: 332.76, avg_h: 7.34,
  sd_date: '2026-12-01', size_group: '10x10', tag: 'FINAL', source: 'kodllin', chocolate_id: 'c', chocolate_no: 'CH_532', barcode: '5000000531',
  packet_id: null, packet_no: null, in_box: true, status: 'available', blocks: [], ...o });

describe('box stock labels (owner 20-12-2026)', () => {
  it('prints Sr #, the sheet code, M/C + lot, pcs, ct, avg H, size and the tag', () => {
    expect(manifestLines(row({}))).toEqual({ top: '#20 · CH · PE19-PE13/JUN01', lot: 'PE19 · PE13/JUN01-26', qty: '28 pcs · 332.760 ct', more: 'Avg H 7.34 · 10×10', tag: 'FINAL LOT' });
    expect(manifestLines(row({ tag: 'YELLOW' })).tag).toBe('YELLOW');
    expect(manifestLines(row({ tag: null })).tag).toBeNull();
    expect(manifestLines(row({ tag: 'slicing' })).tag).toBe('slicing');
    expect(manifestLines(row({ tag: 'OUT SIDE LASER CUR · slicing · 5pcs send' })).tag).toBe('OUT SIDE LASER CUR · slicing · 5pcs send');
  });
  it('QR opens /scan with the chocolate no., or the packet box id', () => {
    expect(manifestQr(row({}))).toBe('/scan?c=CH_532');
    const p = manifestQr(row({ kind: 'packet', packet_id: '7b0c5e10-66aa-4c1e-9b0d-1a5e00000099', packet_no: 'PKT-4' }));
    expect(p).toBe('/scan?c=PEARLBOX%7C7b0c5e10-66aa-4c1e-9b0d-1a5e00000099%7CPKT-4');
  });
  it('a scanned label link is read back as its code', () => {
    expect(unwrapScanUrl('https://pearllgd.com/scan?c=CH_532')).toBe('CH_532');
    expect(normalizeScan('https://pearllgd.com/scan?c=CH_532')).toBe('CH_532');
    expect(unwrapScanUrl('https://pearllgd.com/scan?c=PEARLBOX%7Cabc%7CPKT-4')).toBe('PEARLBOX|abc|PKT-4');
    expect(unwrapScanUrl('B22408')).toBe('B22408');
    expect(normalizeScan('PEARL|3000022408|B22408|24.27ct|')).toBe('3000022408');
  });
});
