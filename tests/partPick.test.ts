// "Only some now" (laser and polish): the typed range, how the picked numbers read, and the rows that are left in the table
import { describe, expect, it } from 'vitest';
import { emptyLot, heightSaved, lotKey, lotOfCells, lotOfInputs, lotPayload, lotProblem, nowIn, restForm } from '../src/lib/laserLot';
import { paint, parseRange, rangeText } from '../src/lib/pickRange';

describe('piece numbers as typed', () => {
  it('ranges and single numbers', () => {
    expect(parseRange('1-7')).toEqual([1, 2, 3, 4, 5, 6, 7]); expect(parseRange('1-5, 12')).toEqual([1, 2, 3, 4, 5, 12]);
    expect(parseRange('7 – 5 ; 6 9')).toEqual([5, 6, 7, 9]); expect(parseRange('12')).toEqual([12]);
  });
  it('anything else is refused, never half taken', () => { for (const t of ['', '  ', 'a', '1-7, x', '0', '1-', '-3', '1-2-3', '1000', '1.5']) expect(parseRange(t), t).toBeNull(); });
  it('reads back short', () => { expect(rangeText([3, 1, 2, 12, 4, 5])).toBe('1–5, 12'); expect(rangeText([8])).toBe('8'); expect(rangeText([])).toBe(''); });
});
describe('only the picked rows', () => {
  const list = lotOfCells([1, 2, 3].map((n) => ({ cell_no: n, before: 3, seed: false })));
  it('all, some, none', () => {
    expect(nowIn(emptyLot, list).map((p) => p.sr)).toEqual([1, 2, 3]); expect(nowIn({ ...emptyLot, some: ['c3', 'c1'] }, list).map((p) => p.sr)).toEqual([1, 3]); expect(nowIn({ ...emptyLot, some: [] }, list)).toEqual([]);
  });
});

describe('drag over the number tiles', () => {
  const all = ['c1', 'c2', 'c3', 'c4', 'c5'];
  it('adds in list order, takes off, and passing twice changes nothing', () => {
    let s = paint(all, ['c4'], 'c2', true); s = paint(all, s, 'c1', true); expect(s).toEqual(['c1', 'c2', 'c4']);
    expect(paint(all, s, 'c2', true)).toEqual(s);
    expect(paint(all, s, 'c2', false)).toEqual(['c1', 'c4']); expect(paint(all, ['c1'], 'c3', false)).toEqual(['c1']);
  });
});

describe('typed heights stay with their piece (pieces 1-5, then 1-10)', () => {
  const list = lotOfCells(Array.from({ length: 30 }, (_, i) => ({ cell_no: i + 1, before: 3, seed: false })));
  const rows = Object.fromEntries(list.slice(0, 5).map((p) => [p.key, { b: '3010', a: '2800' }]));
  const job = { processes: ['Side DLC', 'Separate', 'Same Ht Facing'] };
  const keys = (n: number) => list.slice(0, n).map((p) => p.key);
  const photos = {};
  it('marks only pieces with a typed height', () => {
    expect(list.filter((p) => heightSaved(rows[p.key])).map((p) => p.sr)).toEqual([1, 2, 3, 4, 5]);
    expect([heightSaved(undefined), heightSaved({ b: '' }), heightSaved({ hold: 'crack', w: '1' }), heightSaved({ slices: [{ a: '700' }] }), heightSaved({ seed: { b: '600' } })]).toEqual([false, false, false, true, true]);
  });
  it('sends 10 of 30 with their heights only, and the other 20 keep theirs', () => {
    const later = { ...rows, c20: { a: '2700' } };
    const all10 = { ...later, ...Object.fromEntries(list.slice(5, 10).map((p) => [p.key, { a: '2790' }])) };
    const f = { ...emptyLot, some: keys(10), total: { blocks: '42' }, photos, rows: all10 };
    expect(lotProblem(job, f, list)).toBeNull();   // 11-19 and 21-30 have no height, and are not asked
    expect(lotProblem(job, { ...f, rows: later }, list)).toMatch(/^Piece 6/);
    expect((lotPayload(job, f, list, null).rows as { cell_no: number; height: number }[]).map((r) => [r.cell_no, r.height])).toEqual(keys(10).map((_, i) => [i + 1, i < 5 ? 2.8 : 2.79]));
    expect(restForm(f, keys(10)).rows).toEqual({ c20: { a: '2700' } });
    // the screen keeps the rest under the chocolate's input id, and that is where the lot of the rest looks
    const rest = [{ id: 'i11', piece_type: 'block', part_of: 'choc-input', cell_no: 11 }] as unknown as Parameters<typeof lotKey>[0];
    expect(lotKey(rest, 4)).toBe('choc-input'); expect(lotOfInputs(rest)[0].key).toBe('c11');
  });
});
