// 0178: pieces weighed together. One rule for a packet, a part of it, a box, a label; and the half of a batch that did not go to polish yet.
import { describe, expect, it } from 'vitest';
import type { Box, Item } from '@/lib/boxView';
import { ctNum, ctStats, ctText, weigh } from '@/lib/facts';
import type { Batch } from '@/lib/floor';
import { packetLot } from '@/lib/lotLabel';
import { issueLabels, type PBox } from '@/lib/packets';
import { type PolishJob, polishRest, waitingForPolish } from '@/lib/polish';

const lot = { id: 'L', ct: 150.52, pcs: 34, part: 150.52 / 34 };
const piece = (k: number, o: Partial<Item> = {}): Item => ({ id: `b${k}`, type: 'block', no: `B${k}`, code: null, weight: null, pcs: 1, height: 1.2, color: null, run: 'NOV03-26', machine: 'PE22', ended: null, lot, ...o });
const all = Array.from({ length: 34 }, (_, k) => piece(k));

describe('weigh', () => {
  it('the whole lot is its total, never 0.00 (PKT-35)', () => { expect(weigh(all)).toEqual({ ct: 150.52, about: false, missing: 0 }); expect(ctText(weigh(all))).toBe('150.52 ct'); });
  it('a part of it is about its share', () => { expect(weigh(all.slice(0, 15))).toEqual({ ct: 66.41, about: true, missing: 0 }); expect(ctText(weigh(all.slice(0, 15)))).toBe('≈ 66.41 ct'); expect(ctNum([all[0]])).toBe('≈ 4.43'); });
  it('its own ct and the lots add up', () => { expect(weigh([...all, piece(99, { lot: null, weight: 1.255 }), piece(98, { lot: null, weight: 1.25 })]).ct).toBe(153.03); });
  it('the lot is newer than an old ct of its own', () => { expect(weigh(all.map((i) => ({ ...i, weight: 9 }))).ct).toBe(150.52); });
  it('unknown is said, not 0.00', () => { const u = piece(1, { lot: null }); expect(ctText(weigh([u]))).toBe('not weighed'); expect(ctNum([u])).toBe('–'); expect(ctText(weigh([u, piece(2, { lot: null, weight: 2 })]))).toBe('2.00 ct + 1 not weighed'); expect(ctStats([u, piece(2, { lot: null, weight: 2 })])).toEqual({ ct: null }); });
  it('rounds half up', () => { expect(weigh([{ weight: 142.205 }]).ct).toBe(142.21); });
});

describe('labels', () => {
  const box = (items: Item[]): Box => ({ id: 'p', box_no: 'PKT-35', name: null, location: null, note: null, purpose: 'packet', items, seeds: [] });
  it('packet label', () => { const ct = (b: Box) => packetLot(b, null).stats.at(-1)!.value; expect(ct(box(all))).toBe('150.52'); expect(ct(box(all.slice(0, 15)))).toBe('≈66.41'); expect(ct(box([piece(1, { lot: null })]))).toBe('—'); });
  it('both halves of a split packet', () => { const l = issueLabels({ p: { box: box(all) as unknown as PBox, ids: all.slice(0, 15).map((i) => i.id) } }, {}, { kind: 'polish', id: 'j' }).labels;
    expect(l.map((x) => [x.pcs, x.ct, x.about])).toEqual([[15, 66.41, true], [19, 84.11, true]]); });
});

describe('a batch that went to polish in part', () => {
  const batch = (at: string, steps: number, o: Partial<Batch> = {}) => ({ id: 'B', batch_no: 'P1', cycles_done: 1, weight_now: 90, now_heights: { 1: 2.5, 2: 2.5, 3: 2.5, 4: 2.5 }, last_cycle: { cycle_no: 1, output: 'pieces', is_final: false },
    cells: [1, 2, 3, 4].map((n) => ({ cell_no: n, piece_id: `x${n}`, piece_no: `B${n}`, piece_type: 'block' })), route: { at, steps: Array.from({ length: steps }, () => ({ dept: 'polish', what: '', out_at: '', back_at: null })) }, ...o }) as unknown as Batch;
  const job = (status: string, cells: number[], o: Partial<PolishJob> = {}) => ({ id: cells.join(), batch_id: 'B', after_cycle: 1, status, pieces: cells.map((n) => ({ cell_no: n, piece_id: `x${n}` })), ...o }) as unknown as PolishJob;
  it('the other half waits for polish, with its share of the ct', () => { const r = polishRest(batch('polish', 1), [job('issued', [1, 2])])!; expect(r.cells.map((c) => c.cell_no)).toEqual([3, 4]); expect(r.weight_now).toBe(45); expect(r.rest).toEqual({ of: 4, polished: [] }); });
  it('polished pieces are not "left", but can be found for one more pass', () => { const r = polishRest(batch('lab', 1), [job('received', [1])])!; expect(r.cells).toHaveLength(3); expect(r.rest!.polished.map((c) => c.cell_no)).toEqual([1]); });
  it('nothing left, not certain, or at the laser: not listed', () => {
    expect(polishRest(batch('polish', 1), [job('issued', [1, 2, 3, 4])])).toBeNull(); expect(polishRest(batch('lab', 2), [job('received', [1])])).toBeNull(); expect(polishRest(batch('laser', 1), [job('received', [1])])).toBeNull();
    expect(polishRest(batch('lab', 1), [job('received', [1], { after_cycle: 0 })])).toBeNull(); });
  it('one list with the whole batches', () => { expect(waitingForPolish([batch('lab', 0), batch('polish', 1)], [job('issued', [1])]).map((b) => b.cells.length)).toEqual([4, 3]); });
});
