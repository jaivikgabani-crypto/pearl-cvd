import { describe, expect, it } from 'vitest';
import { nextEmptyCell, sizeFits, sizeQuery } from '../src/lib/pieceSearch';
import type { PieceRow } from '../src/lib/floor';

// redesign plan 16-12-2026: find pieces by "10x10" / "15/15" (length × width ±1 mm, either way round) and by the batch's seed size
const row = (l: number | null, w: number | null): PieceRow => ['id', 'S1', null, 1.2, l, w, 0.5];
describe('piece picker size search', () => {
  it('reads 10x10, 10×10, 10/10 and 10*10', () => {
    for (const q of ['10x10', '10×10', '10/10', '10*10', ' 10 x 10 ']) expect(sizeQuery(q)).toEqual([10, 10]);
    expect(sizeQuery('15.5/14')).toEqual([15.5, 14]);
  });
  it('is not a size search for a number or a name', () => { expect(sizeQuery('2.5')).toBeNull(); expect(sizeQuery('PE04')).toBeNull(); });
  it('matches within 1 mm, either way round', () => {
    expect(sizeFits(row(10.6, 9.2), 10, 10)).toBe(true);
    expect(sizeFits(row(15, 10), 10, 15)).toBe(true);
    expect(sizeFits(row(11.5, 10), 10, 10)).toBe(false);
    expect(sizeFits(row(null, 10), 10, 10)).toBe(false);
  });
});

describe('next cell after adding a piece', () => {
  const g = [{ row: 2, col: 1 }, { row: 1, col: 2 }, { row: 1, col: 1 }, { row: 2, col: 2 }];
  it('goes row by row', () => { expect(nextEmptyCell(g, { row: 1, col: 1 }, () => false)).toEqual({ row: 1, col: 2 }); });
  it('skips filled cells and wraps round', () => {
    const full = new Set(['1:2', '2:2']);
    expect(nextEmptyCell(g, { row: 2, col: 1 }, (r, c) => full.has(`${r}:${c}`))).toEqual({ row: 1, col: 1 });
  });
  it('is null when the grid is full', () => { expect(nextEmptyCell(g, { row: 1, col: 1 }, () => true)).toBeNull(); });
});
