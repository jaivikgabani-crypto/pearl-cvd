import { describe, expect, it } from 'vitest';
import { inVault, outOf } from '@/lib/boxAway';
import { inCells, markBetween } from '@/lib/boxBoard';
import { type Box, boxTotals, type Item, packetsOf } from '@/lib/boxView';

// BOX-5 on 02-01-2027: 21 packets whose batches waited between cycles read as "out", and the box as empty
const block = (id: string, status: string): Item => ({ id, type: 'block', no: id, code: null, weight: 2, pcs: 1, height: 4, color: null, status, run: 'SEP01', machine: 'PE19', ended: null });
const box = (box_no: string, o: Partial<Box> = {}): Box => ({ id: box_no, box_no, name: null, location: null, note: null, items: [], ...o });
const pkt = (box_no: string, items: Item[]) => box(box_no, { purpose: 'packet', in_box_id: 'BOX-5', in_box_no: 'BOX-5', items });
const boards = [box('BOX-5'), pkt('PKT-55', [block('w1', 'in_batch'), block('w2', 'in_batch')]), pkt('PKT-56', [block('m1', 'in_batch')]), pkt('PKT-64', [block('l1', 'at_laser')]), pkt('PKT-65', [block('p1', 'at_polish')])];
const shelfOf = (out: string[]) => { const s = inVault(markBetween(boards, new Set(out))); return { s, packets: packetsOf(s, 'BOX-5') }; };

describe('a packet whose batch waits between cycles is in its box', () => {
  it('is on the shelf and counted; on a machine, at laser and at polish stay out', () => {
    const { s, packets } = shelfOf(['m1']);
    expect(packets.map((p) => p.box_no)).toEqual(['PKT-55']);
    expect(boxTotals(s[0], packets)).toMatchObject({ pk: 1, blocks: 2, ct: expect.objectContaining({}) });
    const marked = markBetween(boards, new Set(['m1']));
    expect(outOf(marked[1])).toBeNull();
    for (const [i, dept] of [[2, 'batch'], [3, 'laser'], [4, 'polish']] as const) expect(outOf(marked[i])).toMatchObject({ dept, rest: 0 });
  });
  it('a batch piece at polish stays out, and so does everything when it is not known', () => {
    expect(shelfOf(['m1', 'w1']).packets[0].items.map((i) => i.id)).toEqual(['w2']);
    expect(packetsOf(inVault(boards), 'BOX-5')).toHaveLength(0);
  });
  it('a cell holds its block (the seed on it is the mother), not a released, held or deleted one', () => {
    const c = { block_id: null, seed_id: null, released_at: null, held_at_cycle: null, deleted_at: null };
    expect(inCells([{ ...c, block_id: 'b', seed_id: 'mother' }, { ...c, seed_id: 's' }, { ...c, block_id: 'x', released_at: 'now' }, { ...c, block_id: 'y', held_at_cycle: 2 }, { ...c, block_id: 'z', deleted_at: 'now' }])).toEqual(['b', 's']);
  });
});
