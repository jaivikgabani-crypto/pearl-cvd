import { describe, expect, it } from 'vitest';
import { parseHeights } from '../src/lib/pasteHeights';

const cells = [1, 2, 3, 4];
describe('parseHeights', () => {
  it('reads plain heights in piece order', () => {
    const r = parseHeights('4.47\n4.50\n4.52\n4.49', cells);
    expect(r.mode).toBe('order');
    expect(r.heights).toEqual({ 1: '4.47', 2: '4.5', 3: '4.52', 4: '4.49' });
  });
  it('reads a single comma or space separated line', () => {
    expect(parseHeights('4.47, 4.50 4.52,4.49', cells).heights).toEqual({ 1: '4.47', 2: '4.5', 3: '4.52', 4: '4.49' });
  });
  it('reads piece-number pairs in any order and skips a header', () => {
    const r = parseHeights('Piece\tHeight (mm)\n#3, 4.6\n1 4.47\nP2 = 4.5', cells);
    expect(r.mode).toBe('pairs');
    expect(r.heights).toEqual({ 1: '4.47', 2: '4.5', 3: '4.6' });
  });
  it('reads table rows from CSV / XLSX', () => {
    expect(parseHeights([['Cell', 'H'], ['1', '4.47'], ['2', '4.5']], cells).heights).toEqual({ 1: '4.47', 2: '4.5' });
  });
  it('accepts a decimal comma', () => {
    expect(parseHeights('4,47\n4,50', cells).heights).toEqual({ 1: '4.47', 2: '4.5' });
  });
  it('reports bad heights, unknown pieces and extra values', () => {
    const p = parseHeights('1 4.47\n2 131.1\n9 4.4', cells);
    expect(p.bad).toEqual(['#2: 131.1']); expect(p.unknown).toEqual([9]); expect(p.heights).toEqual({ 1: '4.47' });
    expect(parseHeights('4.4 4.4 4.4 4.4 4.4', cells).extra).toBe(1);
  });
  it('returns none for text without numbers', () => {
    expect(parseHeights('hello', cells).mode).toBe('none');
  });
});
