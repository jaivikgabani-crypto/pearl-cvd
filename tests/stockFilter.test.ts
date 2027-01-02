import { describe, expect, it } from 'vitest';
import type { Box } from '@/lib/boxView';
import { boxOfPieces, filterLines, filterPackets, NO_BOX, onPhone } from '@/lib/stockFilter';

const box = (id: string, box_no: string, ids: string[], more: Partial<Box> = {}): Box => ({ id, box_no, name: null, location: null, note: null, items: ids.map((i) => ({ id: i, no: i, type: 'block', machine: i === 'a' ? 'PE04' : 'PE09' })) as Box['items'], ...more });
const boxes = [box('1', 'BOX-1', ['a']), box('p', 'PKT-7', ['b'], { purpose: 'packet', in_box_id: '1' }), box('q', 'PKT-8', ['c'], { purpose: 'packet' })];
const rows = [{ id: 'a', weight: 1, height: 3, machine: 'PE04', run: 'MAY-10' }, { id: 'b', weight: 0, height: 5, machine: 'PE09', run: 'MAY-2' }, { id: 'c', weight: 4, height: 4, machine: 'PE09', run: 'MAY-1' }];
const ids = (r: { id: string }[]) => r.map((x) => x.id).join('');

describe('the filters of /stock worked out on the phone', () => {
  const at = boxOfPieces(boxes);
  it('a piece in a packet lies in the box of the packet', () => { expect([...at]).toEqual([['a', 'BOX-1'], ['b', 'BOX-1']]); });
  it('box, no box, machine, no weight', () => {
    expect(ids(filterLines(rows, { box: 'BOX-1' }, at))).toBe('ab');
    expect(ids(filterLines(rows, { box: NO_BOX }, at))).toBe('c');
    expect(ids(filterLines(rows, { machine: 'PE09' }, at))).toBe('bc');
    expect(ids(filterLines(rows, { noweight: '1' }, at))).toBe('b');
  });
  it('largest weight or height first, runs in their number order, newest as it came', () => {
    expect(ids(filterLines(rows, { sort: 'weight' }, at))).toBe('cab');
    expect(ids(filterLines(rows, { sort: 'height' }, at))).toBe('bca');
    expect(ids(filterLines(rows, { sort: 'run' }, at))).toBe('acb');
    expect(ids(filterLines(rows, {}, at))).toBe('abc');
    expect(onPhone({ view: 'old60', wmin: '1' })).toBe(false); expect(onPhone({ sort: 'run' })).toBe(true);
  });
  it('packets by their box and by a machine inside', () => {
    const packets = boxes.slice(1);
    expect(filterPackets(packets, boxes, { box: 'BOX-1' }).map((p) => p.box_no)).toEqual(['PKT-7']);
    expect(filterPackets(packets, boxes, { box: NO_BOX }).map((p) => p.box_no)).toEqual(['PKT-8']);
    expect(filterPackets(packets, boxes, { machine: 'PE04' })).toEqual([]);
  });
});
