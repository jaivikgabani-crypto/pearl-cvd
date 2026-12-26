import { describe, expect, it } from 'vitest';
import { lotKind, lotStats, packetLot, runTight, runWords } from '@/lib/lotLabel';
import { cyclePacket, type PacketInfo, type PBox } from '@/lib/packets';
import type { Box, Item } from '@/lib/boxView';

const it0 = (o: Partial<Item>): Item => ({ id: 'x', type: 'block', no: 'B1', code: null, weight: 1.5, pcs: 1, height: 1.2, color: null, run: 'DEC01-26', machine: 'PE12', ended: null, length: 10.1, width: 9.9, ...o });
const box = (items: Item[], seeds: Item[], o: Partial<Box> = {}): Box => ({ id: 'p', box_no: 'PKT-21', name: null, location: null, note: null, purpose: 'packet', items, seeds, created_at: '2026-12-24T06:00:00Z', ...o });

describe('the 62 × 28.9 mm lot label', () => {
  it('blocks, seeds or both', () => { expect([lotKind(3, 0), lotKind(0, 2), lotKind(3, 2), lotKind(0, 0)]).toEqual(['blocks', 'seeds', 'mixed', 'blocks']); });
  it('the run without the CH / PK the colour block says already', () => {
    expect(runWords('CH · PE12-TR01 · C1')).toBe('PE12 · TR01 · C1'); expect(runWords('PK · PE04-MAY01 · C1-B')).toBe('PE04 · MAY01 · C1-B'); expect(runWords('PKT-41')).toBe('PKT-41'); expect(runTight('CH · PE12-TR01 · C1 · TR')).toBe('PE12-TR01 C1 TR'); });
  it('seeds are in µm with mm beside it, chocolates and blocks in mm', () => {
    expect(lotStats('seeds', { pcs: 8 }, 0.5, 1.2)[1]).toEqual({ label: 'AVG HT · 0.50 mm', value: '500', unit: 'µm' }); expect(lotStats('chocolate', { pcs: 30 }, 3.6, 242.25).map((s) => s.value)).toEqual(['30', '3.60', '242.25']); expect(lotStats('blocks', { pcs: null }, null, null).map((s) => s.value)).toEqual(['—', '—', '—']); });
  it('a mixed packet says both counts and the height of its blocks only', () => {
    const l = packetLot(box([it0({}), it0({ id: 'y', height: 1.4 })], [it0({ id: 's', type: 'seed', height: 0.5 })], { name: 'REJECT · PE12' }), 'CH_1062');
    expect(l.kind).toBe('mixed'); expect(l.stats[0].value).toBe('2 + 1'); expect(l.stats[1]).toMatchObject({ value: '1.30', label: 'AVG HT BLOCKS' }); expect(l.stats[2].value).toBe('4.50'); expect(l.lots).toBe(1); expect(l.spec).toBe('24/12/26 · 10×10 mm · From CH_1062'); });
  it('counts the batches in a packet', () => { expect(packetLot(box([it0({}), it0({ machine: 'PE13' })], []), null).lots).toBe(2); });
});

describe('cyclePacket: the PKT number on a label printed again', () => {
  const p = (id: string, n: number, name: string | null = null): PBox => ({ id, box_no: id, name, location: null, items: Array.from({ length: n }, (_, i) => ({ id: `${id}${i}`, no: 'B1', code: null, weight: 1, height: 1, run: 'DEC01-26', machine: 'PE12' })) });
  const c = (o: Partial<PacketInfo> = {}): PacketInfo => ({ box_no: '', split_seq: 0, name: null, machine: 'PE12', run: 'DEC01-26', cycle: 2, trial: false, chocolate: null, ...o }); const s = { machine: 'PE12', run: 'DEC01-26', cycle: 2, pcs: 28 };
  it('one packet with the same run, cycle and pieces', () => { expect(cyclePacket(s, [p('PKT-9', 28), p('PKT-8', 28)], { 'PKT-9': c(), 'PKT-8': c({ cycle: 1 }) })).toBe('PKT-9'); });
  it('not certain: the batch number stays', () => {
    expect(cyclePacket(s, [p('PKT-9', 5)], { 'PKT-9': c() })).toBeNull(); expect(cyclePacket(s, [p('PKT-9', 28, 'REJECT · PE12')], { 'PKT-9': c() })).toBeNull(); expect(cyclePacket(s, [p('PKT-9', 28), p('PKT-8', 28)], { 'PKT-9': c(), 'PKT-8': c() })).toBeNull(); expect(cyclePacket(s, [], {})).toBeNull(); });
});
