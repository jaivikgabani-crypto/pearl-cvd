import { describe, expect, it } from 'vitest';
import { newCheck, buckets } from '../src/lib/boxCheck';
import { allWorkbook, checkWorkbook, CHECK_HEAD, type Ctx, fileName, LIST_HEAD, lotRow } from '../src/lib/boxExport';
import { type Box, boxLots, type Item } from '../src/lib/boxView';
import { peGuess, peName } from '../src/lib/peCode';
import { readXlsxRows } from '../src/lib/xlsx';

const item = (no: string, o: Partial<Item> = {}): Item => ({ id: no, no, code: null, weight: 100.5, pcs: 30, height: 4.6, color: null, run: 'PE24/JUL01-26', machine: 'PE24', ended: null, ...o });
const box: Box = { id: 'b', box_no: 'BOX-1', name: 'Hold for Laser', location: null, note: null, purpose: 'any', items: [item('CH_1062')] };
const ctx: Ctx = { codes: {}, name: (no, i) => { const g = peGuess(no, { machine: i?.machine, run: i?.run }); return { code: peName(g) ?? no, info: g }; } };
const lots = boxLots(box, [], {});

describe('Excel of the boxes (28-12-2026)', () => {
  it('one row per lot, Pearl Exim code first, nothing secret', () => {
    const row = lotRow('Hold for Laser', lots[0], ctx);
    expect(row).toHaveLength(LIST_HEAD.length);
    expect(row.slice(0, 2)).toEqual(['Hold for Laser', 'Chocolate']); expect(row[3]).toBe('CH_1062'); expect(row[7]).toBe(30); expect(row[8]).toBe(100.5);
    expect(LIST_HEAD.join(' ')).not.toMatch(/recipe|gas|methane|₹|price/i);
  });
  it('file name carries the factory’s day', () => {
    expect(fileName('Hold for Laser', new Date('2026-12-27T20:00:00Z'))).toBe('Hold-for-Laser_2026-12-28.xlsx');
  });
  it('all boxes: a summary and one flat sheet; the check report reads back', async () => {
    expect((await readXlsxRows(allWorkbook([{ box, lots }], ctx)))[1].slice(0, 2).map(String)).toEqual(['Hold for Laser', '1']);
    const b = buckets([{ key: 'chocolate:CH_1062', type: 'chocolate', id: 'CH_1062', no: 'CH_1062' }], newCheck('A'), 'Hold for Laser');
    const rows = await readXlsxRows(checkWorkbook({ box: 'Hold for Laser', by: 'A', started: '2026-12-28T04:00:00Z', now: '2026-12-28T05:00:00Z', buckets: b, name: (n) => n }));
    const at = rows.findIndex((r) => r[0] === CHECK_HEAD[0]); expect(rows[at + 1].slice(0, 2)).toEqual(['Missing', 'Chocolate']);
  });
});
