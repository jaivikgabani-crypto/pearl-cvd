import { describe, expect, it } from 'vitest';
import { findIn, rank } from '../src/lib/search';

const pkt = (no: string) => ({ texts: [no], pcs: 4, ct: 12.5, h: [1.2] });
describe('instant search', () => {
  it('a bare number is the number of a code, then a count, carats or a height', () => {
    expect(['PKT-58', 'PKT-58-A', 'PKT-580', 'B22458'].map((n) => rank('58', pkt(n)))).toEqual([3, 3, 0, 0]);
    expect(rank('29', { texts: ['LJ/0073'], pcs: 29 })).toBe(2);
    expect(rank('73', { texts: ['LJ/0073'] })).toBe(3);
  });
  it('carats and height at the precision typed', () => {
    const f = { texts: ['P1047'], ct: 112.75, h: [4.805] };
    expect([rank('112.75', f), rank('4.80', f), rank('4.21', f), rank('4.80 ct', f)]).toEqual([1, 1, 0, 0]);
  });
  it('run names, piece and job numbers', () => {
    const run = { texts: ['PE06 · SEP 01', 'PE06', 'SEP01-26', 'B21140', 'PJ/0037'] };
    for (const q of ['PE06', 'sep 01', 'b21140', 'PJ/0037', 'pj0037']) expect(rank(q, run), q).toBe(3);
    expect(rank('OCT 02', run)).toBe(0);
  });
  it('closest first; an empty box keeps the list', () => {
    expect(findIn('4', [pkt('PKT-9'), pkt('PKT-4')], (x) => x).map((x) => x.texts[0])).toEqual(['PKT-4', 'PKT-9']);
    expect(findIn(' ', [1, 2], () => ({ texts: [] }))).toEqual([1, 2]);
  });
});
