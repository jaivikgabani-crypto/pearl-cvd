import { describe, expect, it } from 'vitest';
import { awayMap, inVault, outOf, outText, partsOf, repeatsTitle } from '@/lib/boxAway';
import { type Box, boxTotals, type Item, packetsOf } from '@/lib/boxView';

const block = (id: string, status: string, weight: number): Item => ({ id, type: 'block', no: id, code: null, weight, pcs: 1, height: 4, color: null, status, run: 'JUN02', machine: 'PE01', ended: null });
const box = (box_no: string, o: Partial<Box> = {}): Box => ({ id: box_no, box_no, name: null, location: null, note: null, items: [], ...o });
const pkt = (box_no: string, items: Item[], o: Partial<Box> = {}) => box(box_no, { purpose: 'packet', in_box_id: 'BOX-1', in_box_no: 'BOX-1', items, ...o });
// PKT-3 as it was on 31-12-2026: 6 blocks, 128.575 ct on record, 126.73 ct on the scale at issue
const six = [21.429, 21.429, 21.429, 21.429, 21.429, 21.43].map((w, i) => block(`b${i}`, 'at_laser', w));
const job = { job_no: 'LJ/0072', to: 'Paresh Laser', input_weight: 126.73, inputs: six.map((b) => ({ piece_id: b.id, status: 'pending' })) };
const laser = { pending: [job] } as unknown as Parameters<typeof awayMap>[0];

describe('a piece that was issued is not in its box', () => {
  const boxes = [box('BOX-1'), pkt('PKT-3', six), pkt('PKT-53', []), pkt('PKT-4', [block('k1', 'finished', 5), block('k2', 'at_laser', 5)])];
  it('takes a packet that is wholly out, and an emptied one, off the shelf; keeps what is still there', () => {
    const shelf = inVault(boxes, awayMap(laser));
    expect(packetsOf(shelf, 'BOX-1').map((b) => [b.box_no, b.items.length])).toEqual([['PKT-4', 1]]);
    expect(boxTotals(shelf[0], packetsOf(shelf, 'BOX-1'))).toMatchObject({ pk: 1, blocks: 1 });
    expect(boxes[1].items).toHaveLength(6);   // the packet itself is not changed
  });
  it('says where it is, with the ct weighed at issue beside the one on record', () => {
    expect(outText(outOf(boxes[1], awayMap(laser))!)).toBe('6 pcs at the laser · Paresh Laser · LJ/0072 · 126.73 ct sent (on record 128.58 ct)');
  });
  it('never gives the job weight to only a part of the job, or without the board', () => {
    expect(outOf(pkt('PKT-3', six.slice(0, 3)), awayMap(laser))!.sentCt).toBeNull();
    expect(outOf(boxes[1])!).toMatchObject({ dept: 'laser', sentCt: null, rest: 0 });
  });
  it('counts an open polish job too, whose batch pieces stay in_batch', () => {
    const p = { open: [{ job_no: 'PJ/1', to: 'Ravi', weight_in: 5, pieces: [{ piece_id: 'x', held: false }] }] } as unknown as Parameters<typeof awayMap>[1];
    expect(outOf(pkt('PKT-9', [block('x', 'in_batch', 5)]), awayMap(null, p))).toMatchObject({ dept: 'polish', sentCt: 5 });
  });
  it('finds the parts of a split packet', () => {
    expect(partsOf([pkt('PKT-53-B', []), pkt('PKT-53', []), pkt('PKT-5', []), pkt('PKT-53-A', [])], pkt('PKT-53', [])).map((b) => b.box_no)).toEqual(['PKT-53-A', 'PKT-53-B']);
  });
});

describe('the typed packet name is not said twice', () => {
  it('drops a name that is only the run in the headline', () => {
    expect(repeatsTitle('PK · PE01-JUN02', 'PK · PE01-JUN02-26 · C1')).toBe(true);
    expect(repeatsTitle('PE17 OCT01-26 (30 pcs)', 'PK · PE17-OCT01 · C2')).toBe(true);
  });
  it('keeps a name that says more', () => {
    for (const n of ['REJECT · PE01-JUN02', 'LJ/0043 · Paresh', 'PK · PE01-JUN01', null]) expect(repeatsTitle(n, 'PK · PE01-JUN02-26 · C1')).toBe(false);
  });
});

describe('a piece on a batch is not in its packet either', () => {
  const held = { ...block('h', 'in_batch', 5), hold: 'OK' as const };
  const p = pkt('PKT-1', [block('a', 'in_batch', 5), block('b', 'available', 5), held]);
  it('takes it off the shelf and says it is in a batch; a held one stays', () => {
    expect(inVault([p])[0].items.map((i) => i.id)).toEqual(['b', 'h']);
    expect(outOf(p)).toMatchObject({ dept: 'batch', rest: 2 });
    expect(outText(outOf(p)!)).toContain('1 pc in a batch');
  });
});
