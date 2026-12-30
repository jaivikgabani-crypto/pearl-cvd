// One card per block at the laser (PR #180): the order of the boxes, when a card is done.
import { describe, expect, it } from 'vitest';
import { cardDone, putAt, slotsOf } from '../src/lib/laserCard';
import { lotOfCells, type LotRow } from '../src/lib/laserLot';

const job = (slices_per: number | null, ...processes: string[]) => ({ processes, slices_per });
const [p1] = lotOfCells([1].map((n) => ({ cell_no: n, before: 4.5, seed: true })));
const sr = job(null, 'Separate', 'Seed Remove'), slice = job(2, 'Slice');
const at = (j: ReturnType<typeof job>, r: LotRow) => slotsOf(j, p1, r).map((s) => s.at);

describe('the boxes of a card, in measuring order', () => {
  it('block, seed, slices', () => {
    expect(at(sr, {})).toEqual(['b', 'a', 'sb', 'sa']);
    expect(at(slice, {})).toEqual(['b', '0b', '0a', '1b', '1a']);   // nothing of the block is left
    expect(at(job(1, 'Slice', 'Seed Remove'), { remains: true })).toEqual(['b', 'a', 'sb', 'sa', '0b', '0a']);
    expect(at(sr, { uncut: true })).toEqual(['b', 'a']); expect(at(sr, { hold: 'REJECT · x' })).toEqual([]);
  });
  it('the floor height stands in the box only where the seed stays on; it is not asked for again', () => {
    expect(slotsOf(sr, p1, {})[0]).toEqual({ at: 'b', shown: '' });
    expect(slotsOf(slice, p1, {})[0]).toEqual({ at: 'b', shown: '4500' });
  });
  it('writes the same shape the draft always had', () => {
    expect(putAt(sr, { seed: { b: '1' } }, 'sa', '2')).toEqual({ seed: { b: '1', a: '2' } });
    expect(putAt(slice, {}, '1a', '700')).toEqual({ slices: [{}, { a: '700' }] });
    expect(putAt(sr, {}, 'a', '9')).toEqual({ a: '9' });
  });
});

describe('done', () => {
  it('done = no empty box; a held piece needs its ct', () => {
    expect(cardDone(sr, p1, { b: '1', a: '1' })).toBe(false); expect(cardDone(sr, p1, { b: '1', a: '1', seed: { b: '1', a: '1' } })).toBe(true);
    expect(cardDone(sr, p1, { hold: 'x' })).toBe(false); expect(cardDone(sr, p1, { hold: 'x', w: '2' })).toBe(true);
  });
});
