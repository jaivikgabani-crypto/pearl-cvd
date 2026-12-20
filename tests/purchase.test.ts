import { describe, expect, it } from 'vitest';
import { cleanIds, purchaseRows } from '../src/lib/purchase';
import { PURCHASE_COLS } from '../src/lib/templates';
import { readXlsxRows, rowsByHeader, writeXlsx } from '../src/lib/xlsx';

const BAND = '11111111-1111-4111-8111-111111111111';
const photo = (n: number) => ({ id: `0b6f2c1e-6a7d-4c1b-9a51-${String(n).padStart(12, '0')}`, path: `SURAT/2026/12/S10-${String(n).padStart(4, '0')}_x.jpg`, kind: 'piece', taken_at: '2026-12-20T10:00:00Z' });

/** every value under a key ending in id, anywhere in the payload */
const ids = (v: unknown, out: unknown[] = []): unknown[] => {
  if (Array.isArray(v)) v.forEach((x) => ids(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (/(^|_)id$/i.test(k)) out.push(x); ids(x, out); }
  return out;
};

describe('purchase save payload (live bug: invalid input syntax for type uuid: "")', () => {
  it('a 28-row seed purchase from Excel + Bulk Import Images, optional fields blank, sends no "" id', async () => {
    // Excel: weight + height only on most rows; colour / stress / lot / size group blank
    const sheet = [PURCHASE_COLS.map((c) => c.header), ...Array.from({ length: 28 }, (_, i) => [1 + i / 100, '', '', i % 5 ? 1.46 : '', '', '', '', '', ''])];
    const { records } = rowsByHeader(await readXlsxRows(writeXlsx([{ name: 'Seeds', rows: sheet }])), PURCHASE_COLS);
    expect(records).toHaveLength(28);
    // what applyFile builds: blank master ids where the screen had none (e.g. no WHITE colour), band from height
    const rows = records.map((r, i) => ({ size_band_id: r.height ? BAND : '', color_id: '', stress_id: '', weight: r.weight, length: r.length, width: r.width,
      height: r.height, lot_no: r.lot, photos: i % 3 ? [photo(i + 1)] : [] }));
    rows[4].photos = [{ id: '', path: '', kind: 'piece', taken_at: '' }];   // a broken photo entry must never reach the server

    const seeds = purchaseRows(rows, (h) => (h ? BAND : ''));
    const p = cleanIds({ kind: 'seed', site_id: 'site-uuid', party_id: '', purchase_date: '2026-12-20', photos: [], seeds });
    expect(ids(p).filter((x) => x === '')).toEqual([]);
    expect(seeds).toHaveLength(28);
    expect(seeds[1]).toMatchObject({ size_band_id: BAND, color_id: null, stress_id: null, weight: 1.01, length: null, width: null, height: 1.46, lot_no: null });
    expect(seeds[0].size_band_id).toBeNull();                                  // no height → null, and the screen asks for the band
    expect((seeds[4].photos as unknown[]).length).toBe(0);
    expect((seeds[1].photos as { id: string }[])[0].id).toMatch(/^0b6f2c1e/);
    expect(p.party_id).toBeNull();
  });
  it('cleanIds keeps real values and non-id blanks', () => {
    expect(cleanIds({ id: ' ', notes: '', box_id: 'x', rows: [{ piece_id: '' }] })).toEqual({ id: null, notes: '', box_id: 'x', rows: [{ piece_id: null }] });
  });
});
