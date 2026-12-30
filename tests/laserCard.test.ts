// One card per block at the laser (PR #180): the order of the boxes, and fills that only ever write empty ones.
import { describe, expect, it } from 'vitest';
import { addRecent, cardDone, copyTyped, putAt, slotsOf } from '../src/lib/laserCard';
import { lotOfCells, lotPayload, type LotRow } from '../src/lib/laserLot';

const job = (slices_per: number | null, ...processes: string[]) => ({ processes, slices_per });
const [p1, p2] = lotOfCells([1, 2].map((n) => ({ cell_no: n, before: 4.5, seed: true })));
const sr = job(null, 'Separate', 'Seed Remove'), slice = job(2, 'Slice');
const at = (j: ReturnType<typeof job>, r: LotRow) => slotsOf(j, p1, r).map((s) => s.at);

describe('the boxes of a card, in measuring order', () => {
  it('block, seed, slices', () => {
    expect(at(sr, {})).toEqual(['b', 'a', 'sb', 'sa']);
    expect(at(slice, {})).toEqual(['b', '0b', '0a', '1b', '1a']);   // nothing of the block is left
    expect(at(job(1, 'Slice', 'Seed Remove'), { remains: true })).toEqual(['b', 'a', 'sb', 'sa', '0b', '0a']);
    expect(at(sr, { uncut: true })).toEqual(['b', 'a']); expect(at(sr, { hold: 'REJECT · x' })).toEqual([]);
  });
  it('the floor height stands in the box only where the seed stays on; it is never one the person typed', () => {
    expect(slotsOf(sr, p1, {})[0]).toEqual({ at: 'b', shown: '', typed: '' });
    expect(slotsOf(slice, p1, {})[0]).toEqual({ at: 'b', shown: '4500', typed: '' });
  });
  it('writes the same shape the draft always had', () => {
    expect(putAt(sr, { seed: { b: '1' } }, 'sa', '2')).toEqual({ seed: { b: '1', a: '2' } });
    expect(putAt(slice, {}, '1a', '700')).toEqual({ slices: [{}, { a: '700' }] });
    expect(putAt(sr, {}, 'a', '9')).toEqual({ a: '9' });
  });
});

describe('same as above / fill below', () => {
  const copy = (j: ReturnType<typeof job>, from: LotRow, to: LotRow) => copyTyped(j, { p: p1, r: from }, { p: p2, r: to });
  it('fills only the empty boxes, never over a typed height', () => {
    expect(copy(sr, { b: '3800', a: '3700', seed: { b: '750', a: '700' } }, { a: '3650', seed: { a: '690' } })).toEqual({ a: '3650', b: '3800', seed: { a: '690', b: '750' } });
    expect(copy(sr, { a: '3700' }, { a: '3600' })).toBeNull();
  });
  it('never copies a height from the floor or one that is not typed', () => {
    expect(copy(slice, {}, { b: '' })).toBeNull();   // the floor's 4500 of the block above is not copied
    expect(copy(slice, { b: '4400' }, {})).toBeNull();   // the box shows the floor's height: it is not empty
  });
  it('slices go box for box and the number achieved is not changed', () => {
    expect(copy(slice, { slices: [{ b: '800', a: '700' }, { b: '810' }] }, { slices: [{ a: '650' }] })).toEqual({ slices: [{ a: '650', b: '800' }] });
  });
  it('a held piece gives and takes nothing; the block of a sliced-up piece gives no "left"', () => {
    expect(copy(sr, { a: '1', hold: 'x' }, {})).toBeNull(); expect(copy(sr, { a: '3700' }, { hold: 'x' })).toBeNull();
    expect(copy(slice, { a: '3900' }, { remains: true })).toBeNull();   // typed while "remains" was ticked, not ticked now
  });
  it('the payload of a filled card is that of a typed one', () => {
    const typed: LotRow = { b: '3800', a: '3700', seed: { b: '750', a: '700' } };
    const rows = (r: LotRow) => (lotPayload(sr, { rows: { c1: typed, c2: r }, some: null, total: { blocks: '8', seeds: '1' }, photos: {}, go: {}, approver: '' }, [p1, p2], null) as { rows: object[] }).rows;
    expect(rows(copy(sr, typed, {})!)[1]).toEqual({ ...rows(typed)[0], cell_no: 2 });
  });
});

describe('done, and the heights typed last', () => {
  it('done = no empty box; a held piece needs its ct', () => {
    expect(cardDone(sr, p1, { b: '1', a: '1' })).toBe(false); expect(cardDone(sr, p1, { b: '1', a: '1', seed: { b: '1', a: '1' } })).toBe(true);
    expect(cardDone(sr, p1, { hold: 'x' })).toBe(false); expect(cardDone(sr, p1, { hold: 'x', w: '2' })).toBe(true);
  });
  it('newest first, four of them, no nonsense', () => {
    let l: string[] = []; for (const v of ['3100', '0.7', '3100', '31', '', '3200', '3300']) l = addRecent(l, v);
    expect(l).toEqual(['3300', '3200', '3100', '700']);
  });
});
