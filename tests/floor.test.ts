import { describe, expect, it } from 'vitest';
import type { OutboxItem } from '../src/lib/db';
import { availablePieces, type Floor, gridCells, type Machine, project, stackingText, suggestRunNo } from '../src/lib/floor';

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
    // next cycle (chocolate) starts from the previous final heights
    const next = project(f, [item('cycle.start', { cycle_id: 'c2', machine_id: 'm1', start_at: '2026-12-01T02:00:00Z' })]);
    expect(next.machines[0].cycle?.input_type).toBe('chocolate');
    expect(next.machines[0].cycle?.start_heights).toEqual({ 1: 2.5, 2: 2.6, 3: 2.7 });
    expect(next.machines[0].cycle?.weight_entering).toBe(20);
  });
  it('a final chocolate clears the batch', () => {
    const m = machine({ state: 'operational', cycle: { id: 'c1', cycle_no: 1, run_no: null, start_at: '', input_type: 'batch', start_heights: {}, weight_entering: 1 },
      batch: { id: 'b', batch_no: 'PE05/P00336', seed_size: 10, holder_size: 80, recipe: null, moly_stacking_text: null, status: 'growing', total_pieces: 1, total_weight: 1, cells: [], cycles_done: 0, last_cycle: null } });
    const f = project(floor(m), [item('cycle.end', { cycle_id: 'c1', machine_id: 'm1', end_at: '2026-12-01T00:00:00Z', is_final: true, chocolate: { weight: 5 } })]);
    expect(f.machines[0].batch).toBeNull();
  });
  it('pieces used by a queued batch disappear from the available list', () => {
    const p = availablePieces({ seeds: [['p1', 'S1', null, 1, 1, 1, 1], ['p2', 'S2', null, 1, 1, 1, 1]], blocks: [] },
      [item('batch.load', { machine_id: 'm1', cells: [{ piece_id: 'p1' }] })]);
    expect(p?.seeds.map((r) => r[0])).toEqual(['p2']);
  });
});

describe('grid and labels', () => {
  it('round holder: 80/10 → 8×8 grid, corners excluded, same rule as the server', () => {
    const g = gridCells(10, 80);
    expect(g.n).toBe(8);
    expect(g.cells.some((c) => c.row === 1 && c.col === 1)).toBe(false);
    expect(g.cells.some((c) => c.row === 4 && c.col === 4)).toBe(true);
    expect(g.cells.length).toBe(52);
    expect(gridCells(80, 10).n).toBe(0);   // seed must be smaller than holder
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
  it('lowest pieces go to the centre, highest to the edge; numbered 1..n from the centre', () => {
    const pieces = [1.6, 1.3, 1.5, 1.35, 1.45, 1.55, 1.4].map((h, i) => ({ id: `p${i}`, height: h }));
    const out = autoArrange(pieces, 10, 80)!;
    expect(out.map((c) => c.cell_no)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(out[0].height).toBe(1.3);
    const dist = (c: { row: number; col: number }) => Math.hypot(c.row - 4.5, c.col - 4.5);
    expect(dist(out[0])).toBeLessThanOrEqual(dist(out[6]));
    expect(out[6].height).toBe(1.6);
    // heights never go down as we move outward
    for (let i = 1; i < out.length; i++) expect(out[i].height).toBeGreaterThanOrEqual(out[i - 1].height);
    expect(new Set(out.map((c) => `${c.row}-${c.col}`)).size).toBe(7);
  });
  it('refuses more pieces than cells', () => {
    expect(autoArrange(Array.from({ length: 53 }, () => ({ height: 1 })), 10, 80)).toBeNull();
  });
});
