import { describe, expect, it } from 'vitest';
import type { LaserInput } from '../src/lib/laser';
import { beforeText, converted, emptyLot, isWhole, kerf, lotCt, type LotForm, lotKey, lotOfCells, lotOfInputs, lotPayload, lotProblem, type LotRow, lotsOf, notFaced, outLines, parseUm, restForm, tidyUm, umText, wholeJob, wholeLot, wholePayload } from '../src/lib/laserLot';

const job = (slices_per: number | null, ...processes: string[]) => ({ processes, slices_per });
const cells = lotOfCells([1, 2, 3].map((n) => ({ cell_no: n, before: 4.5, seed: true })));
const form = (rows: Record<string, LotRow>, o: Partial<LotForm> = {}): LotForm => ({ ...emptyLot, rows, ...o });
const all = (r: LotRow) => ({ c1: { ...r }, c2: { ...r }, c3: { ...r } });
const inp = (o: Partial<LaserInput>): LaserInput => ({ id: 'i', piece_type: 'block', piece_id: 'p', piece_no: 'B1', code: null, status: 'pending', weight: 10, length: 10, width: 10, height: 4.5, has_seed: false, seed: null, batch_no: null, cells: null, ...o });

describe('heights in µm', () => {
  it('mm and µm are told apart; what is shown is always µm', () => {
    expect(parseUm('4.5')).toBe(4500); expect(parseUm('0,7')).toBe(700); expect(parseUm('700')).toBe(700); expect(parseUm('')).toBeNull(); expect(parseUm('0')).toBeNull(); expect(parseUm('3.24', true)).toBe(3.24);
    expect(umText(3.241)).toBe('3241'); expect(umText(null)).toBe(''); expect(tidyUm('0.7')).toBe('700'); expect(beforeText(job(null, 'Separate'), cells[0], {})).toBe('4500');
  });
});

describe('separate and facing', () => {
  const j = job(null, 'Separate', 'Same Ht Facing');
  it('one total, before from the Result, saved in mm', () => {
    const f = form(all({ a: '4400' }), { total: { blocks: '90' } }); expect(lotProblem(j, f, cells, 100)).toBeNull(); expect(lotCt(j, f, cells)).toBe(90);
    const w = lotPayload(j, f, cells, { id: 'ch', ver: 2 }) as { rows: object[] }; expect(w).toMatchObject({ kind: 'lot', input_id: 'ch', layout_version: 2, blocks_total: 90, seeds_total: null }); expect(w.rows[0]).toEqual({ cell_no: 1, before: 4.5, height: 4.4 });
  });
  it('says what is missing or wrong', () => {
    const p = (f: LotForm) => lotProblem(j, f, cells, 100);
    expect(p(form({ c1: { a: '4400' } }))).toBe('Piece 2: enter the post-facing height.'); expect(p(form(all({ a: '4600' }), { total: { blocks: '90' } }))).toMatch(/4600 µm after is more than 4500 µm before/);
    expect(p(form(all({ a: '4400' })))).toMatch(/enter their total ct/); expect(p(form(all({ a: '4400' }), { total: { blocks: '101' } }))).toMatch(/more than was issued/); expect(p(form(all({ a: '44' }), { total: { blocks: '9' } }))).toMatch(/Check the unit/);
    expect(p(form(all({ hold: 'REJECT · x', w: '3' })))).toMatch(/Every piece is on hold/);
  });
  it('a held piece has its own ct, counted beside the total', () => {
    const f = form({ c1: { a: '4400' }, c2: { a: '4400' }, c3: { hold: 'REJECT · crack' } }, { total: { blocks: '60' } }); expect(lotProblem(j, f, cells, 100)).toBe('Piece 3 is on hold: weigh it on its own.');
    f.rows.c3.w = '20'; expect(lotProblem(j, f, cells, 100)).toBeNull(); expect(lotCt(j, f, cells)).toBe(80); expect((lotPayload(j, f, cells, null) as { rows: object[] }).rows[2]).toMatchObject({ hold: true, reason: 'REJECT · crack', weight: 20 });
  });
  it('only some now: the others are not asked for and keep what was typed', () => {
    const f = form({ c1: { a: '4400' }, c3: { a: '4300' } }, { some: ['c1'], total: { blocks: '30' } }); expect(lotProblem(j, f, cells, 100)).toBeNull(); expect((lotPayload(j, f, cells, null) as { rows: object[] }).rows).toHaveLength(1);
    expect(restForm(f, ['c1'])).toMatchObject({ rows: { c3: { a: '4300' } }, some: null, total: {} }); expect(lotProblem(j, form({}, { some: [] }), cells)).toMatch(/Choose the pieces/);
  });
});

describe('slice', () => {
  const j = job(3, 'Slice'); const one = [cells[0]]; const s = (b: string, a: string) => ({ b, a });
  it('the block becomes seeds; as many lines as were expected', () => {
    expect(converted(j, one[0], {})).toBe(true); expect(outLines(j, form({}), one).map((l) => l.kind)).toEqual(['seeds', 'seeds', 'seeds']);
    const f = form({ c1: { slices: [s('800', '700'), s('800', '700')] } }, { total: { seeds: '4' } }); expect(lotProblem(j, f, one, 10)).toBeNull();
    expect(lotPayload(j, f, one, null)).toMatchObject({ blocks_total: null, seeds_total: 4, rows: [{ before: 4.5, main_remains: false, slices: [{ before: 0.8, height: 0.7 }, { before: 0.8, height: 0.7 }] }] }); expect((lotPayload(j, f, one, null) as { rows: object[] }).rows[0]).not.toHaveProperty('height');
  });
  it('kerf: slices never add up to more than the block', () => {
    const r = { slices: [s('1600', '1500'), s('1600', '1500'), s('1600', '1500')] }; expect(kerf(j, one[0], r)).toEqual({ used: 4800, of: 4500, left: -300 }); expect(lotProblem(j, form({ c1: r }, { total: { seeds: '4' } }), one)).toMatch(/4800 µm of slices do not fit in a block of 4500 µm/);
  });
  it('the main block stays only when ticked: then it needs its height and ct, and counts in the kerf', () => {
    const f = form({ c1: { remains: true, a: '3900', slices: [s('800', '700')] } }, { total: { seeds: '1', blocks: '8' } }); expect(lotProblem(j, f, one)).toMatch(/slices and block do not fit/); f.rows.c1.a = '3600'; expect(lotProblem(j, f, one, 10)).toBeNull(); expect(lotCt(j, f, one)).toBe(9);
  });
  it('a block that was not sliced comes back as it is', () => { const f = form({ c1: { uncut: true, a: '4500' } }, { total: { blocks: '9' } }); expect(lotProblem(j, f, one)).toBeNull(); expect(lotPayload(j, f, one, null)).toMatchObject({ rows: [{ uncut: true, height: 4.5 }] }); });
});

describe('seed remove', () => {
  const j = job(null, 'Seed Remove'); const l = [cells[0]];
  it('blocks and seeds, each with its heights and total', () => {
    const f = form({ c1: { b: '3750', a: '3700', seed: { b: '750', a: '700' } } }, { total: { blocks: '8' } }); expect(lotProblem(j, f, l)).toBe('Weigh all seeds together: enter their total ct.'); f.total.seeds = '1'; expect(lotProblem(j, f, l, 10)).toBeNull();
    expect(lotPayload(j, f, l, null)).toMatchObject({ blocks_total: 8, seeds_total: 1, rows: [{ before: 3.75, height: 3.7, seed: { before: 0.75, height: 0.7 } }] });
  });
  it('a block without its seed on gives no seed', () => expect(outLines(j, form({}), lotOfInputs([inp({})])).map((x) => x.kind)).toEqual(['blocks']));
});

describe('to polish only when faced', () => {
  it('needs both heights; faced when every one went down, or facing was issued', () => {
    const f = (a: string) => form(all({ a })); expect(notFaced(job(null, 'Same Ht Facing'), form({}), cells, 'blocks')).toMatch(/Enter the heights/); expect(notFaced(job(null, 'Separate'), f('4500'), cells, 'blocks')).toMatch(/Not faced/);
    expect(notFaced(job(null, 'Separate'), f('4500'), cells, 'blocks', true)).toBeNull(); expect(notFaced(job(null, 'Separate', 'Same Ht Facing'), f('4500'), cells, 'blocks')).toBeNull(); expect(notFaced(job(null, 'Separate'), f('4400'), cells, 'blocks')).toMatch(/Not faced/);
  });
});

describe('the lots of a job', () => {
  it('whole or separated: Separate is never asked', () => {
    expect(isWhole(job(null, 'Separate', 'Side DLC'), form({}, { whole: true }))).toBe(false); expect(isWhole(job(null, 'Side DLC'), form({}))).toBe(true); expect(isWhole(job(null, 'Seed Remove'), form({}))).toBe(false); expect(isWhole(job(null, 'Seed Remove'), form({}, { whole: true }))).toBe(true);
  });
  it('a chocolate, the rest of one, and the loose pieces are lots of their own', () => {
    const a = inp({ id: 'a', piece_type: 'chocolate' }), r2 = inp({ id: 'r2', part_of: 'z', cell_no: 9 }), r1 = inp({ id: 'r1', part_of: 'z', cell_no: 2 }), b = inp({ id: 'b' });
    expect(lotsOf([b, r2, a, r1]).map((l) => l.map((x) => x.id))).toEqual([['r1', 'r2'], ['a'], ['b']].sort((x, y) => (x[0] === 'b' ? 1 : y[0] === 'b' ? -1 : 0))); expect(lotKey([a], 3)).toBe('a:3'); expect(lotKey([r1, r2])).toBe('z'); expect(lotKey([b])).toBe('pieces');
    expect(lotOfInputs([r1])[0]).toMatchObject({ key: 'c2', sr: 2, ref: { input_id: 'r1' }, inBatch: true }); expect(lotOfInputs([b], [a, r1, inp({ id: 'x' }), b])[0].sr).toBe(2);
  });
  it('a whole chocolate is one line', () => {
    const c = inp({ id: 'c', piece_type: 'chocolate' }), f = form({ whole: { a: '4400' } }, { total: { blocks: '9' } }); expect(lotProblem(wholeJob(job(null, 'Same Ht Facing')), f, wholeLot(c), 10)).toBeNull();
    expect(wholePayload(job(null, 'Same Ht Facing'), f, c)).toEqual({ kind: 'whole', input_id: 'c', weight: 9, before: 4.5, height: 4.4, length: 10, width: 10 });
  });
});
