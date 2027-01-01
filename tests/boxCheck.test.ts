import { describe, expect, it } from 'vitest';
import { addScan, boardIndex, buckets, keyOf, matchLabel, newCheck, openCount, removeScan, resolve, rowMeta, type Seen, unknownKey, whereText } from '../src/lib/boxCheck';
import type { Box, Item } from '../src/lib/boxView';
import { peGuess } from '../src/lib/peCode';

const item = (no: string, o: Partial<Item> = {}): Item => ({ id: no, no, code: null, weight: 1, pcs: 1, height: 1, color: null, run: null, machine: null, ended: null, ...o });
const box = (box_no: string, o: Partial<Box> = {}): Box => ({ id: box_no, box_no, name: null, location: null, note: null, purpose: 'any', items: [], ...o });
const boxes: Box[] = [box('BOX-1', { name: 'Hold', items: [item('CH_1062', { machine: 'PE24', run: 'PE24/JUL01-26' })] }), box('BOX-2', { name: 'Laser', items: [item('CH_1090', { machine: 'PE03', run: 'PE03/JAN02-26' })] }),
  box('PKT-21', { purpose: 'packet', in_box_id: 'BOX-1', items: [item('B22408', { type: 'block' })] })];
const ix = boardIndex(boxes); const info = (no: string) => peGuess(no, {});
const seen = (key: string, no: string, where: string | null = null): Seen => ({ key, type: 'chocolate', id: no, no, at: '2026-12-28T05:00:00Z', where });

describe('what a label names (28-12-2026)', () => {
  it('a chocolate, a packet, a box label, an unknown code', () => {
    expect(matchLabel('CH_1062', ix, {}, info)).toMatchObject({ kind: 'hit', ref: { key: 'chocolate:CH_1062', boxId: 'BOX-1' } });
    expect(matchLabel('PKT-21', ix, {}, info)).toMatchObject({ kind: 'hit', ref: { key: 'packet:PKT-21', boxId: 'BOX-1' } });
    expect(matchLabel('BOX-2', ix, {}, info)).toMatchObject({ kind: 'box', boxId: 'BOX-2' });
    expect(matchLabel('CH_9999', ix, {}, info)).toMatchObject({ kind: 'none' });
  });
  it('says where the app has it', () => {
    expect(whereText(ix.refs.get('chocolate:CH_1090')!, ix, (n) => n)).toContain('Laser');
    expect(whereText(ix.refs.get('block:B22408')!, ix, (n) => n)).toContain('Inside PKT-21');
  });
});

describe('the count', () => {
  const expected = [{ key: keyOf('chocolate', 'CH_1062'), type: 'chocolate' as const, id: 'CH_1062', no: 'CH_1062' }, { key: keyOf('packet', 'PKT-21'), type: 'packet' as const, id: 'PKT-21', no: 'PKT-21' }];
  it('matched, missing, unexpected; the same label twice counts once', () => {
    let c = newCheck('A', '2026-12-28T04:00:00Z');
    c = addScan(c, seen('chocolate:CH_1062', 'CH_1062')).check;
    expect(addScan(c, seen('chocolate:CH_1062', 'CH_1062')).dup).toBe(true);
    c = addScan(c, seen('chocolate:CH_1090', 'CH_1090', 'Laser')).check;
    const b = buckets(expected, c, 'Hold');
    expect([b.matched.length, b.missing.length, b.unexpected.length]).toEqual([1, 1, 1]);
    expect(b.unexpected[0].where).toBe('Laser');
    expect(buckets(expected, removeScan(c, 'chocolate:CH_1090'), 'Hold').unexpected).toHaveLength(0);
  });
  it('a missing one that was taken out stays on the report, closed', () => {
    const c = resolve(newCheck('A'), seen('packet:PKT-21', 'PKT-21'), 'missing', 'Taken out of the box');
    const b = buckets(expected.slice(0, 1), c, 'Hold');
    expect(b.missing.find((r) => r.key === 'packet:PKT-21')).toMatchObject({ closed: true, resolution: 'Taken out of the box' });
    expect(openCount(b.missing)).toBe(1);
  });
  it('a label that was unknown and is known now replaces the unknown one', () => {
    let c = addScan(newCheck('A'), { key: unknownKey('CH_1090'), type: 'unknown', id: null, no: 'CH_1090', at: '', where: 'Not looked up' }).check;
    c = addScan(c, seen('chocolate:CH_1090', 'CH_1090')).check;
    expect(Object.keys(c.scans)).toEqual(['chocolate:CH_1090']);
  });
});

describe('the figures under a row (29-12-2026)', () => {
  const meta = (type: 'chocolate' | 'packet' | 'block', items: Item[]) => rowMeta({ type, items }).join(' · ');
  const ended = '2026-12-26T09:00:00Z';
  it('pieces, ct, ct a piece, last shutdown in factory time', () => {
    expect(meta('chocolate', [item('CH_1', { pcs: 30, weight: 258.79, ended })])).toBe('30 pcs · 258.79 ct · 8.63 ct/pc · Ended 26 Dec');
    expect(meta('chocolate', [item('CH_1', { pcs: 2, weight: 4, ended: '2026-12-26T20:00:00Z' })])).toBe('2 pcs · 4.00 ct · 2.00 ct/pc · Ended 27 Dec');
  });
  it('a packet adds its blocks and seeds and takes the latest end', () => {
    expect(meta('packet', [item('B1', { weight: 1.5, ended: '2026-12-20T09:00:00Z' }), item('B2', { weight: 2.5, ended }), item('S1', { weight: 0.5 })])).toBe('3 pcs · 4.50 ct · 1.50 ct/pc · Ended 26 Dec');
    const lot = { id: 'l', ct: 100, pcs: 4, part: 25 };
    expect(meta('packet', [item('B1', { weight: null, lot }), item('B2', { weight: null, lot })])).toBe('2 pcs · ≈ 50.00 ct · ≈ 25.00 ct/pc');
  });
  it('what is not known is left out, never a 0', () => {
    expect(meta('chocolate', [item('CH_1', { pcs: null, weight: 12, ended })])).toBe('12.00 ct · Ended 26 Dec');
    expect(meta('chocolate', [item('CH_1', { pcs: 30, weight: null })])).toBe('30 pcs');
    expect(meta('packet', [item('B1', { weight: 2 }), item('B2', { weight: 0 })])).toBe('2 pcs');   // not every piece weighed: no total
    expect(meta('packet', [])).toBe('');
    expect(rowMeta(undefined)).toEqual([]);
  });
  it('the board gives each row its own pieces', () => {
    expect(ix.refs.get('packet:PKT-21')!.items.map((i) => i.no)).toEqual(['B22408']);
    expect(ix.refs.get('chocolate:CH_1062')!.items).toHaveLength(1);
  });
});
