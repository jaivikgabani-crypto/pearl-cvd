import { describe, expect, it } from 'vitest';
import { type Box, boxLots, boxTotals, heightText, inLotFilter, type Item, loosePackets, lotMatch, packetsOf, peQuery, pieceMatch, sizeText, splitCodes, tagOf, totalsText } from '../src/lib/boxView';
import { piecesOnly } from '../src/lib/boxRole';
import type { PacketInfo } from '../src/lib/packets';
import { peGuess, peName } from '../src/lib/peCode';

const item = (no: string, o: Partial<Item> = {}): Item => ({ id: no, no, code: null, weight: 1, pcs: 1, height: 1.2, color: null, run: null, machine: null, ended: null, ...o });
const choc = (no: string, machine: string, run: string, o: Partial<Item> = {}) => item(no, { machine, run, pcs: 30, weight: 100.5, height: 4.6, ...o });
const block = (no: string, o: Partial<Item> = {}) => item(no, { type: 'block', machine: 'PE27', run: 'PE27/AUG02-26', length: 10.1, width: 9.8, ...o });
const seed = (no: string, o: Partial<Item> = {}) => item(no, { type: 'seed', length: 10, width: 10, ...o });
const box = (box_no: string, o: Partial<Box> = {}): Box => ({ id: box_no, box_no, name: null, location: null, note: null, purpose: 'any', items: [], ...o });
const pkt = (box_no: string, in_box_id: string | null, items: Item[], o: Partial<Box> = {}) => box(box_no, { purpose: 'packet', in_box_id, items, ...o });

const p21 = pkt('PKT-21', 'BOX-3', [block('B22408', { weight: 1.25, height: 1.2, cell: 7 }), block('B22409', { weight: 2, height: 1.45, cell: 8, hold: 'REJECT' })], { name: 'REJECT · PE27/AUG02-26', seeds: [seed('S0217', { weight: 0.25, height: 0.5 })] });
const p2 = pkt('PKT-2', 'BOX-1', [block('B1001', { machine: 'PE04', run: 'PE04/MAY01-26', weight: 3, height: 2 })]);
const all: Box[] = [box('BOX-1', { purpose: 'laser', items: [choc('CH_1062', 'PE24', 'PE24/JUL01-26'), choc('CH_1004', 'PE04', 'PE04/DEC01-26', { final: true }), choc('CH_1090', 'PE24', 'PE03/JAN02-26')] }),
  box('BOX-3', { name: 'Rejection', role: 'reject' }), box('BOX-4', { name: 'OK', role: 'ok' }), p21, p2, pkt('PKT-9', null, [block('B9')]), pkt('PKT-8', 'gone', [])];
const info: Record<string, PacketInfo> = {};
/** the code the row itself can say (no server) */
const name = (no: string, i?: Item) => { const g = peGuess(no, { machine: i?.machine, run: i?.run, cell: i?.cell, size: i?.length }); return { code: peName(g) ?? no, info: g }; };
const one = (id: string) => boxLots(all[0], packetsOf(all, 'BOX-1'), info).concat(boxLots(all[1], packetsOf(all, 'BOX-3'), info)).find((l) => l.id === id)!;

describe('totals count chocolates and packets (owner 25-12-2026)', () => {
  it('BOX-1 has its packets in it; BOX-3 and BOX-4 say packets and pieces, never "0 chocolates"', () => {
    const t = boxTotals(all[0], packetsOf(all, 'BOX-1')); expect(t).toEqual({ ch: 3, pk: 1, loose: 0, blocks: 1, seeds: 0, pcs: 91, ct: { ct: 304.5, about: false, missing: 0 } });
    expect(totalsText(all[0], t)).toBe('3 chocolates + 1 packet · 91 pcs · 304.50 ct');
    expect(totalsText(all[1], boxTotals(all[1], packetsOf(all, 'BOX-3')))).toBe('1 packet · 2 blocks + 1 seed · 3.50 ct');
    expect(totalsText(all[2], boxTotals(all[2], []))).toBe('Empty');
  });
  it('a piece lying in the box without a packet still counts', () => {
    const b = box('BOX-4', { role: 'ok', items: [block('B1')], seeds: [seed('S1')] }); expect(totalsText(b, boxTotals(b, []))).toBe('2 pieces in no packet · 1 block + 1 seed · 2.00 ct');
  });
  it('which boxes take no chocolates', () => { expect((['hold_laser', 'laser', 'reject', 'ok', 'loading', null] as const).map((role) => piecesOnly({ role }))).toEqual([false, false, true, true, true, false]); expect(piecesOnly(null)).toBe(false); });
  it('packets in no box, or in a box that is gone', () => { expect(loosePackets(all).map((b) => b.box_no)).toEqual(['PKT-9', 'PKT-8']); });
  it('OK / REJECT from the held pieces, else from the name', () => { expect(tagOf({ ...p21, seeds: [], items: [p21.items[1]] })).toBe('REJECT'); expect(tagOf({ ...p2, name: 'OK · PE04' })).toBe('OK'); expect([tagOf(p2), tagOf(p21)]).toEqual([null, null]); });   // only one of three held: not the packet's
});

describe('one list by machine', () => {
  it('PE03, PE04, PE24 …; a moved batch under the machine of its name; chocolates and packets together', () => {
    expect(boxLots(all[0], packetsOf(all, 'BOX-1'), info).map((l) => `${l.machine} ${l.no}`)).toEqual(['PE03 CH_1090', 'PE04 CH_1004', 'PE04 PKT-2', 'PE24 CH_1062']);
  });
  it('All | CH | PK', () => { const l = boxLots(all[0], packetsOf(all, 'BOX-1'), info); expect([l.filter((x) => inLotFilter(x, 'all')).length, l.filter((x) => inLotFilter(x, 'CH')).length, l.filter((x) => inLotFilter(x, 'PK')).map((x) => x.no)]).toEqual([4, 3, ['PKT-2']]); });
  it('a packet says its pieces, sizes, colours, carat and height range', () => {
    const l = one('PKT-21'); expect(l.stats).toMatchObject({ pcs: 3, ct: 3.5, range: '0.50–1.45' }); expect(l.chips).toEqual(['2 blocks + 1 seed', '10×10 mm']);
    expect(boxLots(box('BOX-3'), [pkt('PKT-1', 'BOX-3', [block('B1', { color: 'WHITE' }), block('B2', { color: 'YELLOW', length: 20, width: 20 }), block('B3', { color: 'WHITE' })])], info)[0].chips).toEqual(['3 blocks', '10×10 mm: 2', '20×20 mm: 1', 'WHITE: 2', 'YELLOW: 1']);
    expect(one('CH_1004').chips).toEqual(['Final']); expect(boxLots(all[0], [], info, () => [30, 31.5])[0].chips).toEqual(['30×31.5 mm']);
  });
  it('size and height words', () => { expect([sizeText(10.2, 9.7), sizeText(20, 19), sizeText(12.34, 6), sizeText(null, 3)]).toEqual(['10×10', '20×20', '12.3×6', null]); expect([heightText([{ height: 1.2 }, { height: 1.2 }]), heightText([{ height: null }])]).toEqual(['1.20', null]); });
});

describe('search inside a box', () => {
  const lots = [...boxLots(all[0], packetsOf(all, 'BOX-1'), info), ...boxLots(all[1], packetsOf(all, 'BOX-3'), info)]; const find = (q: string) => lots.filter((l) => lotMatch(q, l, name)).map((l) => l.no);
  it('by code, number and PKT-21 (not PKT-2)', () => {
    expect(find('CH · PE24-JUL01')).toEqual(['CH_1062']); expect(find('CH_1062')).toEqual(['CH_1062']); expect(find('1062')).toEqual(['CH_1062']); expect(find('PKT-21')).toEqual(['PKT-21']); expect(find('pkt 2')).toEqual(['PKT-2']);
    expect(find('PK · PE27-AUG02')).toEqual(['PKT-21']); expect(find('ch')).toHaveLength(3); expect(find('pk')).toEqual(['PKT-2', 'PKT-21']);
  });
  it('by machine and run', () => { expect(find('PE04')).toEqual(['CH_1004', 'PKT-2']); expect(find('pe4 may 01')).toEqual(['PKT-2']); expect(find('PE27 · AUG 02')).toEqual(['PKT-21']); });
  it('by a piece in it', () => { expect(find('B22408')).toEqual(['PKT-21']); expect(find('B · PE27-AUG02 · 07')).toEqual(['PKT-21']); expect(find('B · PE27-AUG02 · 05')).toEqual([]); expect(find('S10-0217')).toEqual(['PKT-21']); });
  it('by carat and height, a range too', () => { expect(find('100.5 ct')).toHaveLength(3); expect(find('3.5ct')).toEqual(['PKT-21']); expect(find('4.6 mm')).toHaveLength(3); expect(find('1.4-1.5')).toEqual(['PKT-21']); expect(find('3-4 ct')).toEqual(['PKT-2', 'PKT-21']); expect(find('9.9')).toEqual([]); });
  it('empty search keeps everything', () => { expect(find('  ')).toHaveLength(5); });
});

describe('search inside a packet', () => {
  const ps = [...p21.items, ...p21.seeds!]; const find = (q: string) => ps.filter((i) => pieceMatch(q, i, name(i.no, i))).map((i) => i.no);
  it('code, number, carat, height, size, hold', () => {
    expect(find('B22408')).toEqual(['B22408']); expect(find('B · PE27-AUG02 · 08')).toEqual(['B22409']); expect(find('S10-0217')).toEqual(['S0217']); expect(find('PE27')).toEqual(['B22408', 'B22409']);
    expect(find('1.25')).toEqual(['B22408']); expect(find('0.5 mm')).toEqual(['S0217']); expect(find('1.2-1.5 mm')).toEqual(['B22408', 'B22409']); expect(find('reject')).toEqual(['B22409']); expect(find('seed')).toEqual(['S0217']); expect(find('CH · PE27-AUG02')).toEqual(['B22408', 'B22409']);
  });
});

describe('codes typed into "Put blocks in this packet"', () => {
  it('a Pearl Exim code keeps its spaces, old numbers may follow each other', () => {
    expect(splitCodes('B22408 C1073, P1091')).toEqual(['B22408', 'C1073', 'P1091']); expect(splitCodes('B · PE04-DEC01 · 07')).toEqual(['B · PE04-DEC01 · 07']);
    expect(splitCodes('B · PE04-DEC01 · 07 B · PE04-DEC01 · 08/2, CH · PE04-DEC01 · C2')).toEqual(['B · PE04-DEC01 · 07', 'B · PE04-DEC01 · 08/2', 'CH · PE04-DEC01 · C2']); expect(splitCodes('PE04 · DEC 01')).toEqual(['PE04 · DEC 01']);
  });
  it('what the server must look up first', () => { expect([peQuery('B22408'), peQuery('C1073'), peQuery('B · PE04-DEC01 · 07'), peQuery('PE04-DEC01 · 07'), peQuery('PE04-DEC01')]).toEqual([null, null, 'B · PE04-DEC01 · 07', 'B · PE04-DEC01 · 07', 'PE04-DEC01']); });
});
