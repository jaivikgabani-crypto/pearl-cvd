import { describe, expect, it } from 'vitest';
import type { PBox, PItem } from '@/lib/packets';
import { holderCt, leftNote, type LeftRead, packetsPayload, partPicks, readLeft, restKey, typedLeft } from '@/lib/partialPick';

const it_ = (id: string, o: Partial<PItem> = {}): PItem => ({ id, no: id, code: null, weight: null, height: 2, run: null, machine: null, status: 'available', ...o });
const box = (no: string, items: PItem[], seeds: PItem[] = []): PBox => ({ id: `id-${no}`, box_no: no, name: null, location: null, purpose: 'packet', items, seeds });
const lot = (id: string, ct: number, pcs: number) => ({ id, ct, pcs, part: ct / pcs });
const A = box('PKT-1', [1, 2, 3, 4, 5, 6].map((n) => it_(`a${n}`, { type: 'block', lot: lot('L', 12, 6) })));
const MIX = box('PKT-2', [it_('b1', { weight: 1 }), it_('b2', { weight: 1 }), it_('gone', { weight: 1, status: 'in_batch' }), it_('held', { weight: 1, status: 'in_batch', hold: 'OK' })], [it_('s1', { weight: 0.5, type: 'seed' })]);
const read = (p: ReturnType<typeof partPicks>[number], ct: string): LeftRead => ({ [p.no]: { ct, of: restKey(p) } });

describe('part of a packet on the holder', () => {
  it('only packets that keep pieces are asked for; blocks, seeds and held ones stay, a piece on a machine does not lie there', () => {
    expect(partPicks([A], new Set(['a1', 'a2', 'a3', 'a4', 'a5', 'a6']))).toEqual([]); expect(partPicks([A], new Set())).toEqual([]);
    const [p] = partPicks([A, MIX], new Set(['b1'])); expect([p.no, p.rest.map((i) => i.id)]).toEqual(['PKT-2', ['b2', 'held', 's1']]); expect(p.left).toEqual({ ct: 2.5, about: false, missing: 0 });
  });
  it('weighed: what was taken is the difference, exact; skipped: about', () => {
    const [p] = partPicks([A], new Set(['a1', 'a2'])); expect(p.left).toEqual({ ct: 8, about: true, missing: 0 }); expect(readLeft(p, {})).toMatchObject({ ct: null, out: { ct: 4, about: true }, problem: null });
    expect(readLeft(p, read(p, '7.7'))).toMatchObject({ ct: 7.7, out: { ct: 4.3, about: false }, problem: null, warn: null });
  });
  it('more than the packet had is refused, far from the estimate is only said', () => {
    const [p] = partPicks([A], new Set(['a1', 'a2'])); expect(readLeft(p, read(p, '12')).problem).toMatch(/whole packet was 12.00/); expect(readLeft(p, read(p, '0')).problem).toMatch(/above 0/); expect(readLeft(p, read(p, '5')).warn).toMatch(/Check the scale/);
  });
  it('one piece more taken: the reading says nothing any more', () => {
    const [p] = partPicks([A], new Set(['a1', 'a2'])); const r = read(p, '7.7'); const [q] = partPicks([A], new Set(['a1', 'a2', 'a3'])); expect(typedLeft(q, r)).toBe(''); expect(readLeft(q, r)).toMatchObject({ ct: null, stale: true }); expect(packetsPayload([q], r)).toEqual({});
  });
  it('two packets in one batch: each its own reading, the holder is the sum', () => {
    const on = new Set(['a1', 'a2', 'b1', 's1']); const parts = partPicks([A, MIX], on); const placed = [...A.items, ...MIX.items, ...MIX.seeds!].filter((i) => on.has(i.id)); const r = read(parts[0], '7.7');
    expect(holderCt(placed, parts, {})).toEqual({ ct: 5.5, about: true, missing: 0 }); expect(holderCt(placed, parts, r)).toEqual({ ct: 5.8, about: false, missing: 0 });
    expect(packetsPayload(parts, r)).toEqual({ packets: [{ box_no: 'PKT-1', left_ct: 7.7, left: ['a3', 'a4', 'a5', 'a6'] }] });
  });
  it('the green tick says weighed or about, and when a reading was not used', () => {
    const s = { box_id: 'x', box_no: 'PKT-1', took: 2, left: 4 };
    expect(leftNote({ packets: [{ ...s, left_ct: 7.7, weighed: true }] })).toContain('4 pcs left, 7.70 ct (weighed)'); expect(leftNote({ packets: [{ ...s, left_ct: 8, left_about: true, not_used: 'changed' }] })).toMatch(/≈ 8.00 ct \(about, not weighed\)\. The reading was not used/);
    expect(leftNote({ packets: [{ ...s, left: 0 }] })).toBeNull(); expect(leftNote(null)).toBeNull();
  });
});
