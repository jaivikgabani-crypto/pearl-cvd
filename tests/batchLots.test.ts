import { describe, expect, it } from 'vitest';
import { batchFacts, batchLots, type BatchMembers, isBatchNo, preferredLots, stillOf } from '../src/lib/batchLots';
import type { Box, Item } from '../src/lib/boxView';
import { slipQr } from '../src/lib/labels';
import { slipPacket } from '../src/lib/resultLabel';
import { lotInBatch } from '../src/lib/useBatchSearch';

const item = (id: string, o: Partial<Item> = {}): Item => ({ id, no: id, code: null, weight: 1, pcs: 1, height: 1, color: null, run: null, machine: null, ended: null, ...o });
const block = (id: string) => item(id, { type: 'block' });
const box = (box_no: string, o: Partial<Box> = {}): Box => ({ id: box_no, box_no, name: null, location: null, note: null, purpose: 'any', items: [], ...o });
const pkt = (no: string, inBox: string | null, items: Item[], name: string | null = null) => box(no, { purpose: 'packet', in_box_id: inBox, items, name });
const members = (pieces: string[], chocolates: BatchMembers['chocolates'] = []): BatchMembers => ({ id: 'b', no: 'P1056', chocolates, pieces: new Set(pieces) });
const boxes: Box[] = [box('BOX-1', { items: [item('CH_1038', { pcs: 30, weight: 200 })] }), box('BOX-2'), pkt('PKT-48', 'BOX-1', [block('a'), block('b')]), pkt('PKT-49', 'BOX-2', [block('c'), block('x')]), pkt('PKT-50', null, [block('r')], 'REJECT · PE07')];

describe('a batch label in the Vault (29-12-2026)', () => {
  it('knows a batch number', () => { expect([isBatchNo('P1038'), isBatchNo('p1056'), isBatchNo('PE20/P00336'), isBatchNo('PKT-48'), isBatchNo('CH_1038'), isBatchNo('P10')]).toEqual([true, true, true, false, false, false]); });
  it('a piece that went on into a later batch is that batch’s now', () => {
    const cell = (batch_id: string, id: string, at: string) => ({ batch_id, block_id: id, seed_id: null, created_at: at });
    expect([...stillOf('b', ['a', 'c'], [cell('b', 'a', '1'), cell('b', 'c', '1'), cell('z', 'c', '2')])]).toEqual(['a']);
  });
  it('one lot: the packet its pieces lie in', () => {
    const l = batchLots(members(['a', 'b']), boxes);
    expect(l.map((x) => [x.no, x.boxId, x.items.length, x.others])).toEqual([['PKT-48', 'BOX-1', 2, 0]]); expect(batchFacts(l[0], 2)).toBe('C2 · 2 pcs · 2.00 ct');
  });
  it('several lots: those in this box first, then those in any box, then the rest', () => {
    const all = batchLots(members(['a', 'c', 'r']), boxes);
    expect(all.map((x) => x.no)).toEqual(['PKT-48', 'PKT-49', 'PKT-50']);
    expect(preferredLots(all, 'BOX-2').map((x) => x.no)).toEqual(['PKT-49']);
    expect(preferredLots(all, 'BOX-9').map((x) => x.no)).toEqual(['PKT-48', 'PKT-49']);
    expect(preferredLots(all.filter((x) => x.no === 'PKT-50'), 'BOX-1').map((x) => x.no)).toEqual(['PKT-50']);
  });
  it('a chocolate in a box, in no box, or growing again', () => {
    expect(batchLots(members([], [{ id: 'CH_1038', no: 'CH_1038', status: 'available' }]), boxes).map((x) => [x.key, x.onBoard])).toEqual([['chocolate:CH_1038', true]]);
    expect(batchLots(members([], [{ id: 'n', no: 'CH_7', status: 'available', pcs: 4, weight: 9 }]), boxes).map((x) => [x.key, x.onBoard, batchFacts(x)])).toEqual([['chocolate:n', false, '4 pcs · 9.00 ct']]);
    expect(batchLots(members([], [{ id: 'n', no: 'CH_7', status: 'in_machine' }]), boxes)).toEqual([]);
  });
  it('the search finds the same lots', () => {
    const lot = (kind: 'CH' | 'PK', id: string, parts: Item[]) => ({ id, kind, parts }) as never;
    expect([lotInBatch(members(['a']), lot('PK', 'PKT-48', [block('a')])), lotInBatch(members([], [{ id: 'k', no: 'CH_2', status: 'available' }]), lot('CH', 'k', [])), lotInBatch(members(['a']), lot('PK', 'PKT-49', [block('c')]))]).toEqual([true, true, false]);
  });
});

describe('the Result label carries the thing’s own number', () => {
  const lots = (p: string[]) => batchLots(members(p), boxes).filter((x) => x.type === 'packet');
  const qr = (no: string) => slipQr('PE07', 'NOV02-26', no);
  it('pieces in their packet: PKT-48 in the QR, not the batch', () => { const p = slipPacket(2, lots(['a', 'b']), boxes); expect(p).toBe('PKT-48'); expect(qr(p ?? 'P1056')).toBe('PKT-48'); });
  it('a held packet beside it is not this label’s', () => { expect(slipPacket(2, lots(['a', 'b', 'r']), boxes)).toBe('PKT-48'); });
  it('no packet yet, several, or another count: the batch number stays', () => { expect([slipPacket(2, [], boxes), slipPacket(3, lots(['a', 'c']), boxes), slipPacket(28, lots(['a']), boxes)]).toEqual([null, null, null]); });
  it('a chocolate: its CH number', () => { expect(qr('CH_1038')).toBe('CH_1038'); });
});
