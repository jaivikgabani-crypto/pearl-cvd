import { describe, expect, it } from 'vitest';
import { fixesOf } from '../src/components/laser/Resend';
import type { OutboxItem } from '../src/lib/db';
import { type Batch, refusedText } from '../src/lib/floor';
import { type Laser, type LaserInput, looseResults, piecesText, projectLaser } from '../src/lib/laser';
import { blankPart, emptySep, heightText, inLot, type SepCell, startWork, whyNotPolish, type Work, workKinds, workPayload, workProblem, workWeight } from '../src/lib/laserSend';

const inp = (o: Partial<LaserInput> = {}): LaserInput => ({ id: 'i', piece_type: 'block', piece_id: 'p', piece_no: 'B1', code: 'B1', status: 'pending', weight: 10, length: 10, width: 10, height: 4, has_seed: false, seed: null, batch_no: null, cells: null, ...o });
const job = (...processes: string[]) => ({ processes });
const choc = inp({ piece_type: 'chocolate', piece_no: 'CH1', code: 'C1', weight: 100, height: 3 });
const cells: SepCell[] = [1, 2, 3].map((n) => ({ cell_no: n, before: 3, seed: true }));
const sep = (o: Partial<Work['sep']> = {}): Work => ({ kind: 'separate', parts: [], sep: { ...emptySep, total: '90', height: { 1: '2.5', 2: '2.5', 3: '2.5' }, ...o } });
const p = (weight: string, before: string, height: string) => ({ ...blankPart, weight, before, height });

describe('what came back', () => {
  it('the processes of the tag decide the first choice', () => {
    expect(workKinds(job('Separate', 'Same Ht Facing'), choc)[0]).toBe('separate'); expect(workKinds(job('Side DLC'), choc)[0]).toBe('whole');
    expect(workKinds(job('Slice'), inp())).toEqual(['slice', 'whole']); expect(workKinds(job('Seed Remove', 'Slice'), inp({ has_seed: true }))[0]).toBe('seed');
    expect(workKinds(job('Seed Remove'), inp({ has_seed: false }))).not.toContain('seed');
  });
  it('height before is filled in from what was issued, block and seed', () => {
    expect(startWork(job('Same Ht Facing'), inp()).parts[0].before).toBe('4');
    expect(startWork(job('Seed Remove'), inp({ has_seed: true, seed: { seed_no: 'S1', weight: 1, length: 9, width: 9, height: 0.8 } })).parts[1]).toMatchObject({ before: '0.8', length: '9' });
  });
});

describe('a separated chocolate', () => {
  const j = job('Separate', 'Same Ht Facing');
  it('ONE total is enough; before comes from the Result', () => {
    expect(workProblem(j, choc, sep(), cells)).toBeNull();
    const w = workPayload(j, choc, sep(), cells, 2) as { rows: Record<string, unknown>[] };
    expect(w).toMatchObject({ kind: 'separate', layout_version: 2, total_weight: 90 }); expect(w.rows[0]).toEqual({ cell_no: 1, before: 3, height: 2.5 });
  });
  it('says what is missing or wrong', () => {
    expect(workProblem(j, choc, sep({ total: '' }), cells)).toMatch(/total ct/); expect(workProblem(j, choc, sep({ total: '101' }), cells)).toMatch(/more than was issued/);
    expect(workProblem(j, choc, sep({ height: { 1: '2.5', 2: '3.5', 3: '2' } }), cells)).toMatch(/Piece 2: 3.5 mm after is more than 3 mm before/);
    expect(workProblem(j, choc, sep(), [{ ...cells[0], before: null }, ...cells.slice(1)])).toBe('Piece 1: enter the height before.');
    expect(workProblem(job('Separate'), choc, sep(), [{ ...cells[0], before: null }, ...cells.slice(1)])).toBeNull();   // before is asked only when faced
    expect(workProblem(j, choc, sep({ held: { 1: 'x', 2: 'x', 3: 'x' } }), cells)).toMatch(/Every piece is on hold/);
  });
  it('a held piece is weighed on its own, needs no height', () => {
    const w = sep({ held: { 3: 'Crack' }, height: { 1: '2.5', 2: '2.5' } });
    expect(workProblem(j, choc, w, cells)).toBe('Piece 3 is on hold: weigh it on its own.');
    const ok = { ...w, sep: { ...w.sep, wts: { 3: '20' } } }; expect(workProblem(j, choc, ok, cells)).toBeNull(); expect(workWeight(j, ok, cells)).toBe(90);
    expect((workPayload(j, choc, ok, cells, 0) as { rows: unknown[] }).rows[2]).toEqual({ cell_no: 3, hold: true, reason: 'Crack', weight: 20 });
  });
  it('every piece weighed: their sum is the total', () => { expect(workWeight(j, sep({ total: '', wts: { 1: '30', 2: '30', 3: '29' } }), cells)).toBe(89); });
  it('with Seed Remove the seed of each piece has its own ct and heights, and counts in the total', () => {
    const js = job('Separate', 'Seed Remove'); const w = sep({ total: '', wts: { 1: '30', 2: '30', 3: '30' }, seeds: { 1: p('1', '0.8', '0.7'), 2: p('1', '0.8', '0.7') } });
    expect(workProblem(js, choc, w, cells)).toBe('Seed of piece 3: enter the ct.'); expect(workProblem(js, choc, w, [cells[0], cells[1], { ...cells[2], seed: false }])).toBeNull(); expect(workWeight(js, w, cells)).toBe(92);
  });
});

describe('blocks', () => {
  it('slice: every part needs ct, before and after', () => {
    const w: Work = { kind: 'slice', parts: [p('4', '2', '1.9'), p('2', '', '0.8')], sep: emptySep };
    expect(workProblem(job('Slice'), inp(), w, [])).toBe('Part 2 · new seed: enter the height before.');
    const ok = { ...w, parts: [w.parts[0], p('2', '0.9', '0.8')] }; expect(workProblem(job('Slice'), inp(), ok, [])).toBeNull();
    expect(workPayload(job('Slice'), inp(), ok, [], 0)).toMatchObject({ kind: 'cut', mode: 'slice', main: { weight: 4, before: 2, height: 1.9 }, slices: [{ weight: 2, kind: 'seed' }] });
  });
  it('seed removed: block and seed', () => { expect(workPayload(job('Seed Remove'), inp(), { kind: 'seed', parts: [p('8', '3', '2.9'), p('1', '0.8', '0.7')], sep: emptySep }, [], 0)).toMatchObject({ mode: 'seed_removal', other: { height: 0.7 } }); });
  it('a block with nothing typed stays at the laser', () => { const w = startWork(job('Same Ht Facing'), inp()); expect(inLot(inp(), w)).toBe(false); expect(inLot(inp(), { ...w, parts: [{ ...w.parts[0], weight: '9' }] })).toBe(true); });
});

describe('to polish only when faced', () => {
  it('nothing typed yet: asks for the heights', () => { expect(whyNotPolish(job('Slice'), [{ i: inp(), w: startWork(job('Slice'), inp()), cells: [] }])).toMatch(/Enter the heights/); });
  it('a whole chocolate never, an unfaced lot never, a faced one yes', () => {
    expect(whyNotPolish(job('Same Ht Facing'), [{ i: choc, w: { kind: 'whole', parts: [p('9', '4', '3')], sep: emptySep }, cells: [] }])).toMatch(/whole chocolate/);
    expect(whyNotPolish(job('Separate', 'Same Ht Facing'), [{ i: choc, w: sep(), cells }])).toBeNull();
    expect(whyNotPolish(job('Separate'), [{ i: choc, w: sep({ height: { 1: '3', 2: '3', 3: '3' } }), cells }])).toMatch(/Not faced/);
    expect(whyNotPolish(job('Separate'), [{ i: choc, w: sep({ height: { 1: '3', 2: '3', 3: '3' } }), cells }], true)).toBeNull();   // faced in an earlier job
    expect(whyNotPolish(job('Side DLC'), [{ i: inp(), w: { kind: 'whole', parts: [p('9', '4', '4')], sep: emptySep }, cells: [] }])).toMatch(/Not faced/);
  });
});

describe('what the others see', () => {
  it('a chocolate says what is inside', () => {
    expect(piecesText([{ piece_type: 'chocolate', cells: Array(32) }])).toBe('1 choc (32 pcs)'); expect(piecesText([{ type: 'chocolate', inside: 1 }, { type: 'block' }])).toBe('1 choc (1 pc) + 1 pc');
    expect(piecesText([{ type: 'block' }, { type: 'seed' }])).toBe('2 pcs'); expect(piecesText([])).toBe('0 pcs');
  });
  it('height line: before → after, average for several', () => {
    expect(heightText([{ before: 3.1, after: 2.5 }])).toBe('3.10 → 2.50 mm'); expect(heightText([{ before: 3, after: 2.4 }, { before: 3.2, after: 2.6 }])).toBe('avg 3.10 → 2.50 mm');
    expect(heightText([{ after: 2 }])).toBe('2.00 mm'); expect(heightText([])).toBeNull();
  });
  it('a correction sends only what changed', () => {
    const items = [{ id: 'a', no: '1', type: 'block' as const, role: 'cell_piece', weight: 3, before: 3.1, after: 2.5 }, { id: 'b', no: '2', type: 'block' as const, role: 'cell_piece', before: 3, after: 2 }];
    expect(fixesOf(items, { a: { height: '2.45', before: '3.1' }, b: {} })).toEqual([{ output_id: 'a', height: 2.45 }]);
  });
  it('refusals are plain words', () => { expect(refusedText('FACED_ONLY (an unfaced piece cannot be polished: send it to the Lab Office Vault)')).toBe('An unfaced piece cannot be polished: send it to the Lab Office Vault.'); });
  it('a sent lot leaves the laser list at once', () => {
    const l = { pending: [{ id: 'j', inputs: [inp({ id: 'a' }), inp({ id: 'b' })] }], chocolates: [], operators: [], parties: [] } as unknown as Laser;
    const it1 = { kind: 'laser.send', payload: { job_id: 'j', work: [{ input_id: 'a' }] } } as unknown as OutboxItem; const it2 = { kind: 'laser.send', payload: { job_id: 'j', work: [{ input_id: 'b' }] } } as unknown as OutboxItem;
    expect(projectLaser(l, [it1]).pending[0].inputs.map((x) => x.status)).toEqual(['received', 'pending']); expect(projectLaser(l, [it1, it2]).pending).toHaveLength(0);
  });
  it('loose results: ended lately in pieces, not yet at the laser', () => {
    const b = (o: object) => ({ id: 'b', cycles_done: 1, cells: [{ piece_type: 'block', piece_id: 'x' }], last_cycle: { output: 'pieces', end_at: '2026-12-20T00:00:00Z', is_final: false }, route: { at: 'lab', steps: [] }, ...o }) as unknown as Batch;
    const now = Date.parse('2026-12-23T00:00:00Z'); expect(looseResults([b({}), b({ route: { at: 'lab', steps: [{ dept: 'laser' }] } }), b({ last_cycle: { output: 'chocolate', end_at: '2026-12-20T00:00:00Z' } })], now)).toHaveLength(1);
  });
});
