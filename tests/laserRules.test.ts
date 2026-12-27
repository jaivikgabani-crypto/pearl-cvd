import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emptyLot, isWhole, lotOfCells, lotPayload, lotProblem, type LotForm, type LotRow, notFaced, outLines, wholeJob, wholeLot, wholePayload } from '../src/lib/laserLot';
import type { LaserInput } from '../src/lib/laser';
import { aimsFor, aimsOf, comesBack, DLC, FACE_WORD, FACING, faceDefault, facesPieces, heightCols, isFaced, issueProblem, LASER_PROCESSES, needed, packetsOut, type PieceType, polishStop, presetFits, presetOf, PRESETS, SEED_REMOVE, SEPARATE, SLICE, SLICES_WORD, tooLow, UNFACED, WHOLE_NO_POLISH, withNeeded } from '../src/lib/laserRules';
import { aimText } from '../src/lib/seedHeight';

/** every way to tick the five processes */
const ALL = Array.from({ length: 2 ** LASER_PROCESSES.length }, (_, k) => LASER_PROCESSES.filter((_, i) => k & (1 << i))); const SOME = ALL.filter((p) => p.length);
const cells = lotOfCells([1, 2].map((n) => ({ cell_no: n, before: 4.5, seed: true })));
/** the table filled in as the laser would, whatever the job asks */
const filled = (p: string[]): LotForm => { const row: LotRow = { ...(p.includes(SEED_REMOVE) ? { b: '3800', seed: { b: '700', a: '500' } } : {}), a: '3600', ...(p.includes(SLICE) ? { slices: [{ b: '800', a: '700' }, { b: '800', a: '700' }] } : {}) };
  return { ...emptyLot, rows: { c1: row, c2: row }, total: { blocks: '20', seeds: '4' } }; };

describe('every combination of processes', () => {
  it.each(SOME.map((p) => [p.join(' + '), p] as const))('%s', (_, p) => {
    const has = (x: string) => p.includes(x); const two = has(FACING) || has(SEED_REMOVE) || has(SLICE); const job = { processes: p, slices_per: has(SLICE) ? 2 : null };
    // heights: one box, or before and after of every piece
    expect(heightCols(p)).toBe(two ? 'two' : 'one');
    // what comes back
    expect(comesBack(p)).toBe(has(SEPARATE) || has(SLICE) ? 'pieces' : two ? 'ask' : 'whole'); if (comesBack(p) !== 'ask') for (const w of [true, false]) expect(isWhole(job, { ...emptyLot, whole: w })).toBe(comesBack(p) === 'whole');
    // targets
    expect(aimsFor(p)).toEqual({ face: has(FACING) || has(SLICE), seed: has(SEED_REMOVE), slices: has(SLICE) });
    const aim = { face: aimsFor(p).face ? 4000 : null, slices: has(SLICE) ? 2 : null }; expect(issueProblem(p, ['block'], aim)).toBeNull();
    if (aimsFor(p).face) expect(issueProblem(p, ['block'], { ...aim, face: null })).toContain(FACE_WORD); if (has(SLICE)) expect(issueProblem(p, ['block'], { ...aim, slices: null })).toContain(SLICES_WORD);
    expect(issueProblem(p, ['seed'], aim) === null).toBe(p.length === 1 && has(FACING));
    // slicing a chocolate brings Side DLC and Separate with it, nothing else brings anything
    const c = withNeeded(p, ['chocolate']); expect(c).toEqual(LASER_PROCESSES.filter((x) => has(x) || (has(SLICE) && (x === DLC || x === SEPARATE)))); expect(withNeeded(p, ['block'])).toEqual(p); expect(withNeeded(c, ['chocolate'])).toEqual(c);
    if (comesBack(p) === 'whole') { expect(packetsOut(p)).toEqual(['chocolate']); return; }
    // the table: filled in, nothing is missing; packets and the polish gate follow the rules
    const f = filled(p); expect(lotProblem(job, f, cells, 100)).toBeNull(); const lines = outLines(job, f, cells); expect([...new Set(lines.map((l) => l.kind))].sort()).toEqual([...packetsOut(p, false)].sort());
    for (const k of ['blocks', 'seeds'] as const) if (lines.some((l) => l.kind === k)) expect(notFaced(job, f, cells, k)).toBe(two ? null : UNFACED);
    const w = lotPayload(job, f, cells, null) as { rows: { before: number | null }[] }; expect(w.rows.every((r) => (two ? r.before! > 0 : r.before === null))).toBe(true);
    // both heights are asked for as soon as there are two
    if (two) { const g = filled(p); g.rows = Object.fromEntries(Object.entries(g.rows).map(([k, r]) => [k, { ...r, b: '' }])); expect(lotProblem(job, g, cells, 100)).toMatch(/pre-facing height|before slicing/); }
  });
});

describe('the four ways of the floor', () => {
  const choc: LaserInput = { id: 'c', piece_type: 'chocolate', piece_id: 'p', piece_no: 'CH_1', code: null, status: 'pending', weight: 10, length: 10, width: 10, height: 4.5, has_seed: false, seed: null, batch_no: null, cells: null };
  it('only Side DLC: whole, one height, vault only', () => {
    const j = { processes: [DLC] }; expect(isWhole(j, { ...emptyLot, whole: false })).toBe(true); const f: LotForm = { ...emptyLot, rows: { whole: { a: '4500' } }, total: { blocks: '9' } };
    expect(lotProblem(wholeJob(j), f, wholeLot(choc), 10)).toBeNull(); expect(wholePayload(j, f, choc)).toMatchObject({ kind: 'whole', before: null, height: 4.5 }); expect(WHOLE_NO_POLISH).toMatch(/Lab Office Vault/); expect(notFaced(wholeJob(j), f, wholeLot(choc), 'blocks')).toBe(UNFACED);
  });
  it('Separate: a lower height than known is still not faced', () => { const f = filled([DLC, SEPARATE]); expect(notFaced({ processes: [DLC, SEPARATE] }, f, cells, 'blocks')).toBe(UNFACED); expect(notFaced({ processes: [DLC, SEPARATE] }, f, cells, 'blocks', true)).toBeNull(); });
  it('Facing: a loss is not needed, both heights are', () => { expect(polishStop([FACING], [{ b: 4500, a: 4500 }])).toBeNull(); expect(polishStop([FACING], [{ b: null, a: 4500 }])).toMatch(/Enter the heights/); expect(isFaced([FACING], { b: 4400, a: 4500 })).toBe(false); });
  it('Seed Remove: the known height is with the seed, so it is never taken as "before"', () => {
    const f: LotForm = { ...emptyLot, rows: { c1: { a: '3700', seed: { b: '700', a: '700' } } }, total: { blocks: '9', seeds: '1' } }; const j = { processes: [SEPARATE, SEED_REMOVE] }, one = [cells[0]];
    expect(lotProblem(j, f, one)).toBe('Piece 1: enter the pre-facing height.'); f.rows.c1.b = '3700'; expect(lotProblem(j, f, one)).toBeNull(); expect(notFaced(j, f, one, 'blocks')).toBe(UNFACED); expect(notFaced(j, f, one, 'seeds')).toBe(UNFACED); f.rows.c1.a = '3600'; expect(notFaced(j, f, one, 'blocks')).toBeNull();
  });
  it('Slice: a block that stays is lower but not faced, unless Facing was issued', () => {
    const f: LotForm = { ...emptyLot, rows: { c1: { a: '3000', remains: true, slices: [{ b: '800', a: '700' }] } }, total: { blocks: '8', seeds: '1' } }, one = [cells[0]];
    expect(notFaced({ processes: [SLICE] }, f, one, 'blocks')).toBe(UNFACED); expect(notFaced({ processes: [SLICE] }, f, one, 'seeds')).toBeNull(); expect(notFaced({ processes: [SLICE, FACING] }, f, one, 'blocks')).toBeNull();
  });
});

describe('issue', () => {
  it('three groups; a chocolate that is sliced is separated first', () => {
    const [face, seed, slice] = PRESETS; expect(face.procs).toEqual([DLC, SEPARATE, FACING]); expect(seed.procs).toEqual([DLC, SEPARATE, FACING, SEED_REMOVE]); expect(withNeeded(slice.procs, ['block'])).toEqual([SLICE, FACING]); expect(withNeeded(slice.procs, ['chocolate'])).toEqual([DLC, SEPARATE, SLICE, FACING]);
    for (const x of PRESETS) for (const t of ['chocolate', 'block'] as PieceType[]) expect(presetOf(withNeeded(x.procs, [t]), [t])).toBe(x.id); expect(presetOf([DLC], ['chocolate'])).toBeNull();
    expect(PRESETS.filter((x) => presetFits(x, ['block'])).map((x) => x.id)).toEqual(['slice']); expect(PRESETS.filter((x) => presetFits(x, ['chocolate']))).toHaveLength(3); expect(PRESETS.filter((x) => presetFits(x, ['seed']))).toHaveLength(0);
  });
  it('Side DLC done already is not asked again', () => expect(needed([SLICE], ['chocolate'], [DLC])).toEqual([SEPARATE]));
  it('facing aims at the average; who is lower is counted', () => {
    expect(faceDefault([4.5, 4.4, 4.6, null])).toEqual({ um: 4500, low: 4400 }); expect(faceDefault([null, 0])).toBeNull(); expect(tooLow([4.5, 4.4, 4.6, null], 4500)).toBe(1); expect(facesPieces([FACING])).toBe(true); expect(facesPieces([FACING, SLICE])).toBe(false);
  });
  it('nothing ticked, or a seed with more than facing', () => { expect(issueProblem([], ['block'], { face: null, slices: null })).toMatch(/Choose the process/); expect(issueProblem([SLICE], ['seed'], { face: 700, slices: 2 })).toMatch(/A seed can only be faced/); });
});

describe('the targets of a saved job', () => {
  it('two heights, and jobs of before with one', () => {
    expect(aimsOf({ processes: [FACING, SEED_REMOVE], target_um: 4500, sr_target_um: 500 })).toEqual({ face: 4500, seed: 500, slices: null }); expect(aimsOf({ processes: [FACING, SEED_REMOVE], target_um: 500, sr_target_um: 500 })).toEqual({ face: null, seed: 500, slices: null });
    expect(aimsOf({ processes: [SEED_REMOVE], target_um: 500 })).toEqual({ face: null, seed: 500, slices: null }); expect(aimsOf({ processes: [SLICE], target_um: 700, slices_per: 4 })).toEqual({ face: 700, seed: null, slices: 4 }); expect(aimsOf({ processes: [DLC], target_um: 700, slices_per: 4 })).toEqual({ face: null, seed: null, slices: null });
    expect(aimText([FACING, SEED_REMOVE], 4500, null, 500)).toBe('To 4500 µm · SR 500 µm');
  });
});

it('no laser screen keeps its own rules', () => {
  const own = ['src/components', 'src/app'].flatMap((d) => readdirSync(d, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx')).map((f) => `${d}/${f}`)).filter((f) => /includes\('(Separate|Side DLC|Same Ht Facing|Seed Remove|Slice)'\)|has\(job, '/.test(readFileSync(f, 'utf8'))); expect(own).toEqual([]);
});
