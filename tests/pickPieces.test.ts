import { describe, expect, it } from 'vitest';
import type { PolishReturn } from '../src/lib/batchSources';
import type { PieceRow, Pieces } from '../src/lib/floor';
import { closest, isYellow, leftText, middle, sizeOf, stockGroups, wanted } from '../src/lib/pickPieces';

const row = (id: string, h: number | null, o: { no?: string; ct?: number | null; l?: number; run?: string | null; mc?: string | null; col?: string } = {}): PieceRow => [id, o.no ?? id, null, o.ct ?? 1, o.l ?? 10, o.l ?? 10, h, null, o.mc === undefined ? 'PE22' : o.mc, o.run === undefined ? 'PE22/NOV02-26' : o.run, o.col ?? 'White'];
const seed = (id: string, lot: string, h: number) => row(id, h, { no: `201226/10/10/0.01-1.20/SC01/${lot}_${id}`, mc: null, run: null });
const pieces: Pieces = { seeds: [seed('s1', 'PS1002', 0.31), seed('s2', 'PS1002', 0.3), seed('s3', 'PS1003', 500), row('s4', 0.4, { no: 'S20140', mc: null, run: null })],
  blocks: [row('b1', 0.8), row('b2', 0.9), row('b3', 0.7), row('b4', 1.5, { run: 'NOV02-26' }), row('b5', 2.1, { mc: 'PE05', run: 'P00333' }), row('b6', 2, { l: 7, col: 'Yellow' }), row('b7', 0.82), row('b8', null, { mc: null, run: null })] };
const ret = (id: string, at: string, ids: string[], o: Partial<PolishReturn> = {}): PolishReturn => ({ job_id: id, job_no: `PJ/${id}`, at, batch_no: 'P1080', machine: 'PE22', run: 'NOV02-26', after_cycle: 1, box: null, pieces: ids.map((x) => ({ t: 'block', id: x })), ...o });
const all = (used: string[] = []) => stockGroups(pieces, [ret('1', '2026-12-20T00:00:00Z', ['b1', 'b2']), ret('2', '2026-12-24T00:00:00Z', ['b2', 'b3'])], { b7: { no: 'PKT-28', name: 'OK · Pkt 7' } }, new Set(used));
const names = (gs: ReturnType<typeof all>) => gs.map((g) => `${g.key}:${g.list.map((x) => x.row[0]).join()}`);

describe('one list of every free piece', () => {
  it('each piece stands in one group: the newest return, its packet, its lot, its run', () => {
    expect(names(all())).toEqual(['j2:b3,b2', 'j1:b1', 'lPS1002:s2,s1', 'lPS1003:s3', 'oseed:s4', 'rPE22 NOV02-26:b4,b6', 'rPE05 P00333-:b5', 'bPKT-28:b7', 'oblock:b8']);
    const n = all().reduce((k, g) => k + g.list.length, 0); expect(n).toBe(pieces.seeds.length + pieces.blocks.length);
  });
  it('what is on the holder is gone from it', () => expect(names(all(['b2', 'b3']))[0]).toBe('j1:b1'));
  it('back from polish first, then what is closest in height; without a holder the biggest', () => {
    expect(wanted(all(), {}).map((g) => g.key).slice(0, 4)).toEqual(['j2', 'j1', 'lPS1002', 'rPE22 NOV02-26']); expect(wanted(all(), { target: 0.8 }).map((g) => g.key).slice(2, 4)).toEqual(['bPKT-28', 'oseed']);
  });
  it('height match, type, colour, size and polish narrow the pieces inside the groups', () => {
    expect(names(wanted(all(), { target: 0.8, near: 0.1 }))).toEqual(['j2:b3,b2', 'j1:b1', 'bPKT-28:b7']); expect(names(wanted(all(), { yellow: true }))).toEqual(['rPE22 NOV02-26:b6']); expect(names(wanted(all(), { size: 7 }))).toEqual(['rPE22 NOV02-26:b6']);
    expect(wanted(all(), { type: 'seed' }).every((g) => g.list.every((x) => x.type === 'seed'))).toBe(true); expect(wanted(all(), { polish: true }).map((g) => g.key)).toEqual(['j2', 'j1']);
  });
  it('search: a packet by its name, a lot, a run, a size', () => { expect(names(wanted(all(), { q: 'Pkt 7' }))).toEqual(['bPKT-28:b7']); expect(names(wanted(all(), { q: 'PS1002' }))).toEqual(['lPS1002:s2,s1']); expect(names(wanted(all(), { q: 'PE05' })).length).toBe(1); expect(names(wanted(all(), { q: '7x7' }))).toEqual(['rPE22 NOV02-26:b6']); });
});
describe('heights', () => {
  const p = (...hs: (number | null)[]) => hs.map((h, i) => ({ type: 'block' as const, row: row(`x${i}`, h) }));
  it('the middle is the median, not the average, and 500 "mm" is no height', () => { expect(middle([0.8, 0.82, 0.84, 1.9])).toBe(0.83); expect(middle([0.8, 500, null])).toBe(0.8); expect(middle([500])).toBeNull(); expect(all().find((g) => g.key === 'lPS1003')).toMatchObject({ odd: 1, mid: null, heights: null }); });
  it('a group bigger than the free places gives the ones closest to its middle, or to the holder', () => {
    const g = p(0.74, 0.8, 0.81, 0.82, 0.93); expect(closest(g, 3, null).take.map((x) => x.row[6])).toEqual([0.8, 0.81, 0.82]); expect(closest(g, 3, null).left.map((x) => x.row[6])).toEqual([0.74, 0.93]); expect(closest(g, 2, 0.95).take.map((x) => x.row[6])).toEqual([0.82, 0.93]); expect(closest(g, 0, null).take).toEqual([]);
  });
  it('unknown heights go last, odd ones never with a group', () => { const c = closest(p(0.8, null, 500, 0.9), 9, null); expect(c.take.map((x) => x.row[6])).toEqual([0.8, null, 0.9]); expect(leftText(c.left)).toBe('1 left out: 1 with a height to check'); });
  it('names the ones left out', () => { expect(leftText(p(0.93, 0.74))).toBe('2 left out: 0.74 and 0.93 mm'); expect(leftText(p(0.1, 0.2, 0.3, 0.4, 0.5))).toBe('5 left out: 0.10–0.50 mm'); expect(leftText([])).toBe(''); });
});
it('the seed size most pieces have', () => { expect(sizeOf(all().flatMap((g) => g.list))).toBe(10); expect(sizeOf([{ type: 'block', row: row('q', 1, { l: 6.8 }) }])).toBe(7); expect(sizeOf([{ type: 'block', row: ['q', 'q', null, null, null, null, 1] }])).toBeNull(); });
it('yellow', () => expect(['Yellow', 'white', null].map(isYellow)).toEqual([true, false, false]));
