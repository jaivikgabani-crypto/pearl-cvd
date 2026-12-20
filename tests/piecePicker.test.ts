import { describe, expect, it } from 'vitest';
import { exactQuery, lotCode, nextEmptyCell, pieceFilter, sizeFits, sizeQuery } from '../src/lib/pieceSearch';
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

describe('pieceFilter (Make a batch: height · size · search)', () => {
  // [id, no, barcode, ct, length, width, height, origin, machine, run]
  const a: PieceRow = ['a', 'S1001', '1000001001', 0.25, 10, 10, 1.2, null, 'PE04', 'MAY01-26'];
  const b: PieceRow = ['b', 'B2002', '3000002002', 0.4, 15, 15, 1.6, null, 'PE02', 'DEC03-26'];
  const c: PieceRow = ['c', 'S1003', '1000001003', 0.3, 10.8, 9.4, null];
  const run = (f: Parameters<typeof pieceFilter>[0]) => [a, b, c].filter(pieceFilter(f)).map((r) => r[0]);
  it('height range (blank = open; a piece without height drops out once a range is set)', () => {
    expect(run({ hMin: '', hMax: '', size: null, q: '' })).toEqual(['a', 'b', 'c']);
    expect(run({ hMin: '1.5', hMax: '', size: null, q: '' })).toEqual(['b']);
    expect(run({ hMin: '', hMax: '1.3', size: null, q: '' })).toEqual(['a']);
  });
  it('square seed size ±1 mm', () => {
    expect(run({ hMin: '', hMax: '', size: 10, q: '' })).toEqual(['a', 'c']);
    expect(run({ hMin: '', hMax: '', size: 15, q: '' })).toEqual(['b']);
  });
  it('quick search: machine · run, number, short code, ct', () => {
    expect(run({ hMin: '', hMax: '', size: null, q: 'PE04 May 01' })).toEqual(['a']);
    expect(run({ hMin: '', hMax: '', size: null, q: 'b2002' })).toEqual(['b']);
    expect(run({ hMin: '', hMax: '', size: null, q: 'S1003' })).toEqual(['c']);
    expect(run({ hMin: '', hMax: '', size: null, q: '0.4' })).toEqual(['b']);
    expect(run({ hMin: '', hMax: '1.3', size: 10, q: 'PE' })).toEqual(['a']);   // all filters together
  });
});

describe('exact search beats the size filter (bug 20-12-2026: S20243 → "0 available")', () => {
  // [id, no, barcode, ct, length, width, height]
  const s: PieceRow = ['s', '201226/10/10/0.01-1.20/SC01/PS1002_5', '1000020243', 0.4, 8.56, 8.49, 0.65];
  const t: PieceRow = ['t', '201226/10/10/0.01-1.20/SC01/PS1002_6', '1000020244', 0.4, 10.1, 10, 0.7];
  const o: PieceRow = ['o', '201226/15/15/1.21-2.00/SC01/PS10021_1', '1000020300', 0.9, 8.5, 8.5, 1.4];
  const blk: PieceRow = ['k', 'PS1002/B3', '3000000777', 1.1, 14, 14, 1.9];
  const run = (q: string, size: number | null = 10) => [s, t, o, blk].filter(pieceFilter({ hMin: '', hMax: '', size, q })).map((r) => r[0]);
  it('a seed tagged 10/10 counts as 10×10 even below 9 mm', () => { expect(run('', 10)).toEqual(['s', 't']); });
  it('short code, barcode, purchase no. and lot code find every size', () => {
    expect(run('S20243')).toEqual(['s']);
    expect(run('1000020243')).toEqual(['s']);
    expect(run('PUR/201226/1002')).toEqual(['s', 't', 'k']);   // not PS10021
    expect(run('ps1002')).toEqual(['s', 't', 'k']);
  });
  it('lot codes', () => {
    expect(lotCode('PUR/201226/1002')).toBe('PS1002'); expect(lotCode('PUR/201226/0005')).toBe('PS5'); expect(lotCode('PS1002')).toBe('PS1002');
    expect(lotCode('PE04')).toBeNull(); expect(exactQuery('S20243')).toBe(true); expect(exactQuery('PE04 May 01')).toBe(false); expect(exactQuery('10x10')).toBe(false);
  });
});
