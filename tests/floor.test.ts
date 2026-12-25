import { describe, expect, it } from 'vitest';
import type { OutboxItem } from '../src/lib/db';
import { availablePieces, batchMatches, batchTitle, depositionArea, firstRunNo, fitToGrid, type Floor, gridCells, type Machine, normFloor, serverGridCells, project, readingAge, stackingText, suggestRunNo } from '../src/lib/floor';

const machine = (over: Partial<Machine> = {}): Machine => ({ id: 'm1', code: 'PE05', site_id: 's', capacity_kw: 12, area: '1st Floor', area_sort: 0, state: 'prep_needed',
  since: '2026-12-01T00:00:00Z', down_reason: null, checklist_run_id: null, checklist_done: [], checklist_complete: null, batch: null, cycle: null,
  runs_this_month: 0, last_reading: null, ...over });
const floor = (m: Machine): Floor => ({ server_time: '', machines: [m], recipes: [{ id: 'r1', name: 'Main Run' }], reasons: [],
  checklist_steps: Array.from({ length: 8 }, (_, i) => ({ step_no: i + 1, title: `s${i + 1}` })), colors: [], stress: [],
  molies: [{ id: 'mo1', moly_no: 'F/80/4/F/no/0001', kind: 'Flat', diameter: 80, thickness: 4, button: 'no', code: null },
           { id: 'mo2', moly_no: 'G/64/4/G/0.5(G45)/0002', kind: 'Groove', diameter: 64, thickness: 4, button: '0.5', code: null }] });
let t = 0;
const item = (kind: string, payload: Record<string, unknown>): OutboxItem => ({ client_id: `c${t}`, kind, payload, device_time: new Date(Date.UTC(2026, 11, 1, 0, t++)).toISOString(),
  person_session_id: 'ps', status: 'pending', attempts: 0, created_at: t });

describe('offline projection of a full cycle', () => {
  it('checklist → load → start → reading → end, entirely from queued items', () => {
    const cells = [1, 2, 3].map((n) => ({ cell_no: n, row: 4, col: 3 + n, piece_type: 'seed', piece_id: `p${n}`, piece_no: `S${n}`, start_weight: 1, start_width: 8.5, start_height: 1 }));
    const items = [
      item('checklist.start', { run_id: 'run', machine_id: 'm1' }),
      ...Array.from({ length: 8 }, (_, i) => item('checklist.step', { run_id: 'run', machine_id: 'm1', step_no: i + 1 })),
    ];
    let f = project(floor(machine()), items);
    expect(f.machines[0].state).toBe('available');
    items.push(item('batch.load', { batch_id: 'b', machine_id: 'm1', recipe_id: 'r1', seed_size: 10, holder_size: 80, moly_ids: ['mo1'], cells }));
    f = project(floor(machine()), items);
    expect(f.machines[0].state).toBe('loaded');
    expect(f.machines[0].batch?.total_weight).toBe(3);
    expect(f.molies.map((m) => m.id)).toEqual(['mo2']);
    items.push(item('cycle.start', { cycle_id: 'c1', machine_id: 'm1', start_at: '2026-11-22T10:00:00Z', run_no: 'PE05/NOV01-26' }));
    items.push(item('reading.add', { reading_id: 'r', machine_id: 'm1', record_type: 'hourly', power: 5 }));
    f = project(floor(machine()), items);
    expect(f.machines[0].state).toBe('operational');
    expect(f.machines[0].cycle?.cycle_no).toBe(1);
    expect(f.machines[0].cycle?.weight_entering).toBe(3);
    expect(f.machines[0].last_reading?.power).toBe(5);
    items.push(item('cycle.end', { cycle_id: 'c1', machine_id: 'm1', end_at: '2026-12-01T00:00:00Z', is_final: false, chocolate: { weight: 20 },
      heights: [{ cell_no: 1, final: 2.5 }, { cell_no: 2, final: 2.6 }, { cell_no: 3, final: 2.7 }] }));
    f = project(floor(machine()), items);
    const m = f.machines[0];
    expect(m.state).toBe('prep_needed');
    expect(m.batch?.cycles_done).toBe(1);
    expect(m.batch?.last_cycle?.final_heights).toEqual({ 1: 2.5, 2: 2.6, 3: 2.7 });
    expect(m.pending).toBe(items.length);
    // entries already sent are replayed over an older snapshot but are not "waiting" on this phone
    expect(project(floor(machine()), items.map((i) => ({ ...i, status: 'sent' as const }))).machines[0].pending ?? 0).toBe(0);
    // next cycle (chocolate) starts from the previous final heights
    const next = project(f, [item('cycle.start', { cycle_id: 'c2', machine_id: 'm1', start_at: '2026-12-01T02:00:00Z' })]);
    expect(next.machines[0].cycle?.input_type).toBe('chocolate');
    expect(next.machines[0].cycle?.start_heights).toEqual({ 1: 2.5, 2: 2.6, 3: 2.7 });
    expect(next.machines[0].cycle?.weight_entering).toBe(20);
    // separate pieces that went through the laser: the next cycle starts from what the batch weighs now, not the last cycle's weight
    const lab = floor(machine({ batch: { ...m.batch!, last_cycle: { ...m.batch!.last_cycle!, output: 'pieces', output_weight: 1.8, chocolate: null }, weight_now: 1.53 } }));
    expect(project(lab, [item('cycle.start', { cycle_id: 'c3', machine_id: 'm1', start_at: '2026-12-02T02:00:00Z' })]).machines[0].cycle?.weight_entering).toBe(1.53);
  });
  it('a final chocolate approved by an Admin clears the batch', () => {
    const m = machine({ state: 'operational', cycle: { id: 'c1', cycle_no: 1, run_no: null, start_at: '', input_type: 'batch', start_heights: {}, weight_entering: 1 },
      batch: { id: 'b', batch_no: 'PE05/P00336', seed_size: 10, holder_size: 80, recipe: null, moly_stacking_text: null, status: 'growing', total_pieces: 1, total_weight: 1, cells: [], cycles_done: 0, last_cycle: null } });
    const f = project(floor(m), [item('cycle.end', { cycle_id: 'c1', machine_id: 'm1', end_at: '2026-12-01T00:00:00Z', is_final: true, final_approved_by: 'admin', chocolate: { weight: 5 } })]);
    expect(f.machines[0].batch).toBeNull();
  });
  it('pieces used by a queued batch disappear from the available list', () => {
    const p = availablePieces({ seeds: [['p1', 'S1', null, 1, 1, 1, 1], ['p2', 'S2', null, 1, 1, 1, 1]], blocks: [] },
      [item('batch.load', { machine_id: 'm1', cells: [{ piece_id: 'p1' }] })]);
    expect(p?.seeds.map((r) => r[0])).toEqual(['p2']);
  });
});

describe('movable batches (owner 03-12-2026)', () => {
  it('made without a machine → waits; started on PE06 → freed at end → started again on PE05', () => {
    const cells = [1, 2].map((n) => ({ cell_no: n, row: 4, col: 3 + n, piece_type: 'seed', piece_id: `p${n}`, piece_no: `S${n}`, start_weight: 1, start_width: 8.5, start_height: 1 }));
    const m1 = machine({ state: 'available' }), m2 = machine({ id: 'm2', code: 'PE06', state: 'available' });
    const base: Floor = { ...floor(m1), machines: [m1, m2] };
    const items = [item('batch.load', { batch_id: 'b', recipe_id: 'r1', seed_size: 10, holder_size: 80, cells })];
    let f = project(base, items);
    expect(f.batches?.map((b) => b.id)).toEqual(['b']);
    expect(f.machines.every((m) => m.state === 'available' && !m.batch)).toBe(true);
    items.push(item('cycle.start', { cycle_id: 'c1', machine_id: 'm2', batch_id: 'b', start_at: '2026-12-01T00:00:00Z' }));
    f = project(base, items);
    expect(f.batches).toEqual([]);
    expect(f.machines[1].state).toBe('operational');
    expect(f.machines[1].batch?.machine).toBe('PE06');
    items.push(item('cycle.end', { cycle_id: 'c1', machine_id: 'm2', end_at: '2026-12-02T00:00:00Z', is_final: false, free_machine: true, chocolate: { weight: 5 },
      heights: [{ cell_no: 1, final: 2 }, { cell_no: 2, final: 2.2 }] }));
    f = project(base, items);
    expect(f.machines[1].state).toBe('prep_needed');
    expect(f.machines[1].batch).toBeNull();
    expect(f.batches?.[0].cycles_done).toBe(1);
    expect(f.batches?.[0].last_cycle?.machine).toBe('PE06');
    items.push(item('cycle.start', { cycle_id: 'c2', machine_id: 'm1', batch_id: 'b', start_at: '2026-12-02T05:00:00Z' }));
    f = project(base, items);
    expect(f.batches).toEqual([]);
    expect(f.machines[0].cycle?.cycle_no).toBe(2);
    expect(f.machines[0].cycle?.input_type).toBe('chocolate');
    expect(f.machines[0].cycle?.start_heights).toEqual({ 1: 2, 2: 2.2 });
    expect(f.machines[0].batch?.machine).toBe('PE06');   // keeps the machine of its first start
  });
  it('separate pieces at the end: no chocolate; next cycle starts from the pieces (heights + weight)', () => {
    const cells = [1, 2].map((n) => ({ cell_no: n, row: 4, col: 3 + n, piece_type: 'seed', piece_id: `p${n}`, piece_no: `S${n}`, start_weight: 1, start_width: 8.5, start_height: 1 }));
    const m1 = machine({ state: 'available' });
    const items = [item('batch.load', { batch_id: 'b', recipe_id: 'r1', seed_size: 10, holder_size: 80, cells }),
      item('cycle.start', { cycle_id: 'c1', machine_id: 'm1', batch_id: 'b', start_at: '2026-12-01T00:00:00Z' }),
      item('cycle.end', { cycle_id: 'c1', machine_id: 'm1', end_at: '2026-12-02T06:00:00Z', is_final: false, free_machine: true, result: 'pieces', pieces_weight: 2.4, chocolate: null,
        heights: [{ cell_no: 1, final: 1.9 }, { cell_no: 2, final: 2.0 }] })];
    let f = project(floor(m1), items);
    expect(f.batches?.[0].last_cycle?.output).toBe('pieces');
    expect(f.batches?.[0].last_cycle?.chocolate).toBeNull();
    items.push(item('cycle.start', { cycle_id: 'c2', machine_id: 'm1', batch_id: 'b', start_at: '2026-12-02T08:00:00Z' }));
    f = project(floor(m1), items);
    expect(f.machines[0].cycle?.input_type).toBe('batch');
    expect(f.machines[0].cycle?.weight_entering).toBe(2.4);
    expect(f.machines[0].cycle?.start_heights).toEqual({ 1: 1.9, 2: 2.0 });
  });
  it('a batch still held by a cleaned machine (old flow) moves to the machine it starts on', () => {
    const b = { id: 'b', batch_no: 'PE05/P00300', seed_size: 10, holder_size: 80, recipe: null, moly_stacking_text: null, status: 'growing', total_pieces: 1, total_weight: 1,
      cells: [], cycles_done: 1, last_cycle: null, machine: 'PE05' };
    const m1 = machine({ state: 'available', batch: b }), m2 = machine({ id: 'm2', code: 'PE06', state: 'available' });
    const f = project({ ...floor(m1), machines: [m1, m2], batches: [{ ...b, held_by: 'PE05' }] },
      [item('cycle.start', { cycle_id: 'c2', machine_id: 'm2', batch_id: 'b', start_at: '2026-12-02T05:00:00Z' })]);
    expect(f.machines[0].batch).toBeNull();
    expect(f.machines[1].batch?.id).toBe('b');
    expect(f.machines[1].batch?.batch_no).toBe('PE05/P00300');
    expect(f.batches).toEqual([]);
  });
});

describe('deposition area', () => {
  it('piece length × width over the moly area; no length = square', () => {
    const d = depositionArea([{ length: 10, width: 10 }, { width: 10 }, { width: null }], 80);
    expect(d.area).toBe(200);
    expect(d.total).toBeCloseTo(5026.55, 1);
    expect(d.pct).toBeCloseTo(3.98, 2);
    expect(d.missing).toBe(1);
  });
  it('make a batch: Σ L × W over π (D/2)², a piece without L or W counts as the seed size squared', () => {
    const d = depositionArea([{ length: 10, width: 10 }, { length: 9.5, width: 10.2 }, { width: 10 }, {}], 80, 10);
    expect(d.area).toBeCloseTo(100 + 96.9 + 100 + 100, 6);
    expect(d.estimated).toBe(2); expect(d.missing).toBe(0);
    expect(d.pct).toBeCloseTo((d.area / (Math.PI * 40 * 40)) * 100, 6);
    expect(depositionArea(Array.from({ length: 32 }, () => ({ length: 10, width: 10 })), 80, 10).pct).toBeCloseTo(63.66, 2);   // 3,200 / 5,027 mm²
  });
});

describe('grid and labels', () => {
  it('legacy server grid (saved batches): 80/10 → 8×8, centres inside the circle', () => {
    const g = serverGridCells(10, 80);
    expect(g.n).toBe(8);
    expect(g.cells.some((c) => c.row === 1 && c.col === 1)).toBe(false);
    expect(g.cells.length).toBe(52);
    expect(serverGridCells(80, 10).n).toBe(0);   // seed must be smaller than holder
  });
  // every corner of every seed inside the moly circle less the edge margin (owner 16-12-2026: true physical fit)
  const allInside = (s: number, d: number) => gridCells(s, d).cells.every((c) =>
    [[-1, -1], [-1, 1], [1, -1], [1, 1]].every(([a, b]) => Math.hypot(c.x + (a * s) / 2, c.y + (b * s) / 2) <= d / 2 - 1 + 1e-9));
  it('moly Ø 80 + 10 mm seeds: 32–37 pieces, all four corners inside', () => {
    const g = gridCells(10, 80);
    expect(g.cells.length).toBeGreaterThanOrEqual(32); expect(g.cells.length).toBeLessThanOrEqual(37);
    expect(allInside(10, 80)).toBe(true);
    expect(gridCells(80, 10).cells).toHaveLength(0);
  });
  it('smaller moly or bigger seeds hold fewer pieces', () => {
    const n80 = gridCells(10, 80).cells.length;
    expect(gridCells(10, 64).cells.length).toBeLessThan(n80); expect(allInside(10, 64)).toBe(true);
    expect(gridCells(15, 80).cells.length).toBeLessThan(n80); expect(allInside(15, 80)).toBe(true);
  });
  it('picks the better alignment (seed on the centre or four around it)', () => {
    // 64/10: one seed on the centre fits 21; four around the centre fits fewer
    const g = gridCells(10, 64); expect(g.cells.some((c) => c.x === 0 && c.y === 0)).toBe(true);
    expect(gridCells(10, 80).cells.some((c) => c.x === 0 && c.y === 0)).toBe(false);   // 80/10: four around the centre wins
  });
  it('every layout is accepted by the server check (rows / cols 1..n, centre in the holder) and numbered row by row', () => {
    for (let d = 20; d <= 200; d += 3) for (let s = 2; s < d / 2; s += 1.5) {
      const g = gridCells(s, d); const n = Math.floor(d / s);
      for (const c of g.cells) {
        expect(c.row >= 1 && c.row <= n && c.col >= 1 && c.col <= n).toBe(true);
        expect(Math.hypot((c.col - 0.5) * s - d / 2, (c.row - 0.5) * s - d / 2)).toBeLessThanOrEqual(d / 2);
      }
      expect(new Set(g.cells.map((c) => `${c.row}-${c.col}`)).size).toBe(g.cells.length);
      for (let i = 1; i < g.cells.length; i++) expect(g.cells[i].row > g.cells[i - 1].row || (g.cells[i].row === g.cells[i - 1].row && g.cells[i].col > g.cells[i - 1].col)).toBe(true);
      expect(allInside(s, d)).toBe(true);
    }
  }, 20_000);   // ~5.3 s on the GitHub runner, just over the 5 s default
  it('a layout change keeps pieces in place, else the nearest free cell', () => {
    const a = gridCells(10, 80).cells, b = gridCells(10, 64).cells;
    const kept = fitToGrid([a[0], a[5]], a); expect(kept).toEqual([a[0], a[5]]);
    const moved = fitToGrid(a.slice(0, 3), b); expect(moved.every(Boolean)).toBe(true);
    expect(new Set(moved.map((c) => `${c!.row}-${c!.col}`)).size).toBe(3);
    expect(fitToGrid(a, b).filter((c) => c === null)).toHaveLength(a.length - b.length);   // no room: null
  });
  it('moly stacking text like Kodllin', () => {
    expect(stackingText(floor(machine()).molies)).toBe('80*4(F) & 64*4*0.5(G45)');
  });
  it('run number PE01/SEP01-26 format (IST month)', () => {
    expect(suggestRunNo('PE01', 0, new Date('2026-09-10T06:00:00Z'))).toBe('PE01/SEP01-26');
    expect(suggestRunNo('PE01', 2, new Date('2026-11-30T20:00:00Z'))).toBe('PE01/DEC03-26');   // 01:30 IST on 1 Dec
  });
});

import { autoArrange } from '../src/lib/floor';
describe('auto layout by height', () => {
  it('lowest pieces go to the centre, highest to the edge; numbered 1..n top to bottom, left to right', () => {
    const pieces = [1.6, 1.3, 1.5, 1.35, 1.45, 1.55, 1.4].map((h, i) => ({ id: `p${i}`, height: h }));
    const out = autoArrange(pieces, 10, 80)!;
    expect(out.map((c) => c.cell_no)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    // numbering walks row by row, left to right
    for (let i = 1; i < out.length; i++) expect(out[i].row > out[i - 1].row || (out[i].row === out[i - 1].row && out[i].col > out[i - 1].col)).toBe(true);
    const dist = (c: { x: number; y: number }) => Math.hypot(c.x, c.y);   // mm from the moly centre
    const byDist = [...out].sort((a, b) => dist(a) - dist(b));
    expect(byDist[0].height).toBe(1.3);
    expect(Math.max(...out.map((c) => c.height))).toBe(1.6);
    expect(dist(out.find((c) => c.height === 1.6)!)).toBeGreaterThanOrEqual(dist(byDist[0]));
    // placement unchanged: heights never go down as we move outward
    for (let i = 1; i < byDist.length; i++) if (dist(byDist[i]) > dist(byDist[i - 1]) + 1e-9) expect(byDist[i].height).toBeGreaterThanOrEqual(byDist[i - 1].height);
    expect(new Set(out.map((c) => `${c.row}-${c.col}`)).size).toBe(7);
  });
  it('refuses more pieces than cells', () => {
    const max = gridCells(10, 80).cells.length;
    expect(autoArrange(Array.from({ length: max }, () => ({ height: 1 })), 10, 80)).toHaveLength(max);
    expect(autoArrange(Array.from({ length: max + 1 }, () => ({ height: 1 })), 10, 80)).toBeNull();
    expect(autoArrange(Array.from({ length: 22 }, () => ({ height: 1 })), 10, 64)).toBeNull();   // Ø 64 holds 21
  });
});

describe('batch name (machine + run, owner 10-12-2026)', () => {
  const b = { batch_no: 'P1078', ident_machine: 'PE01', ident_run: 'MAY01-26', former_nos: [{ no: 'P1001', from_cycle: 1, to_cycle: 1 }] };
  it('names a batch by the machine it is or was last on and its run, else its number', () => {
    expect(batchTitle(b)).toMatch(/^PE01 · MAY 01(-26)?$/);
    expect(batchTitle(b, '', 'PE07')).toMatch(/^PE07 · MAY 01(-26)? \(from PE01\)$/);
    expect(batchTitle({ ...b, last_cycle: { machine: 'PE07' } })).toMatch(/^PE07 · MAY 01(-26)? \(from PE01\)$/);   // back in the lab: where it ran last
    expect(batchTitle({ batch_no: 'P9' })).toBe('P9');
    expect(batchTitle(null)).toBe('New batch');
  });
  it('finds it by name typed any way, batch no. or an earlier no.', () => {
    for (const q of ['pe01 may01', 'P01 may 0126', 'may 01', 'P1078', 'p1001']) expect(batchMatches(b, q)).toBe(true);
    expect(batchMatches(b, 'pe07 may01')).toBe(false);
  });
  it('first run name: own machine, or the first machine in front when it starts elsewhere', () => {
    expect(firstRunNo(b, 'PE01')).toBe('PE01/MAY01-26');
    expect(firstRunNo(b, 'PE07')).toBe('PE01/MAY01-26');
    expect(firstRunNo({ batch_no: 'P1' }, 'PE07')).toBeNull();
  });
});

describe('readingAge: hours without a reading in the running cycle (owner 12-12-2026)', () => {
  const now = Date.parse('2026-12-12T12:00:00Z');
  const at = (h: number) => new Date(now - h * 3_600_000).toISOString();
  it('counts from the last reading taken in this cycle', () => {
    expect(readingAge({ since: at(40), cycle: { start_at: at(40) } as never, last_reading: { taken_at: at(3) } as never }, now)).toEqual({ h: 3, none: false });
  });
  it('ignores a reading from an earlier cycle and counts from the cycle start', () => {
    expect(readingAge({ since: at(40), cycle: { start_at: at(40) } as never, last_reading: { taken_at: at(4512) } as never }, now)).toEqual({ h: 40, none: true });
  });
  it('a cycle with no reading at all counts from its start', () => {
    expect(readingAge({ since: at(2), cycle: { start_at: at(2) } as never, last_reading: null }, now)).toEqual({ h: 2, none: true });
  });
});

describe('online-only saves', async () => {
  const { attemptKey, photoIdsOf, refusedText } = await import('../src/lib/floor');
  it('finds every attached photo', () => {
    expect(photoIdsOf({ photos: [{ id: 'a' }], rows: [{ photos: [{ id: 'b' }] }, { slices: [{ photos: [{ id: 'c' }] }] }] })).toEqual(['a', 'b', 'c']);
  });
  it('the same form submission keeps its id; another machine or batch does not share it', () => {
    expect(attemptKey('cycle.end', { machine_id: 'm1', cycle_id: 'c1', remark: 'a' })).toBe(attemptKey('cycle.end', { machine_id: 'm1', cycle_id: 'c1', remark: 'b' }));
    expect(attemptKey('cycle.end', { machine_id: 'm1', cycle_id: 'c1' })).not.toBe(attemptKey('cycle.end', { machine_id: 'm2', cycle_id: 'c2' }));
    expect(attemptKey('batch.load', { batch_id: 'b1' })).not.toBe(attemptKey('batch.load', { batch_id: 'b2' }));
  });
  it('plain words for refusals', () => {
    expect(refusedText('NO_VALID_PERSON_SESSION')).toMatch(/sign-in has ended/);
    expect(refusedText('SEED_NOT_AVAILABLE S1 (is in_batch)')).toBe('SEED NOT AVAILABLE S1 (is in batch)');
  });
});

describe('normFloor', () => {
  it('turns a null cells list into [] (grown chocolate batch, PEARL-CVD-F/H)', () => {
    const f = floor(machine({ batch: { id: 'b1', cells: null } as unknown as Machine['batch'] }));
    f.batches = [{ id: 'b2', cells: null } as unknown as NonNullable<Floor['batches']>[number]];
    const n = normFloor(f);
    expect(n.batches![0].cells).toEqual([]); expect(n.machines[0].batch!.cells).toEqual([]);
  });
});

import { hhmm } from '../src/lib/floor';
describe('hhmm (owner 21-12-2026)', () => {
  it('rounds to the nearest minute', () => {
    expect(hhmm(7.7)).toBe('7:42');
    expect(hhmm(159)).toBe('159:00');
    expect(hhmm(313.6)).toBe('313:36');
    expect(hhmm(6 + 59 / 60)).toBe('6:59');
    expect(hhmm(0)).toBe('0:00');
    expect(hhmm(-1)).toBe('0:00');
    expect(hhmm(null)).toBe('—');
  });
});
