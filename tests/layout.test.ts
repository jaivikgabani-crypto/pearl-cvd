import { describe, expect, it } from 'vitest';
import { autoArrange, fillHolder, gridCells, type Floor, project } from '../src/lib/floor';
import { activeSlots, type DefectRow, drawnRadius, freeSlots, halfCols, MAX_IN_ROW, movePiece, numberCells, pieceStates, placeCells, refitRows, roomForRow, rowSlots, rowsOf, slotKey, tagText, unplaced, verKey } from '../src/lib/layout';

const R = [4, 6, 6, 6, 6, 4];
const fill = (rows: number[], size = 10) => rowSlots(rows, size).map((s, i) => ({ ...s, piece_id: `p${i + 1}`, height: i + 1 }));
const order = <T extends { x: number; y: number }>(cs: T[]) => [...cs].sort((a, b) => a.y - b.y || a.x - b.x);

describe('rows and numbers', () => {
  it('the best fit of the app is the same places as its rows drawn centred, for every usual moly', () => {
    for (const d of [60, 64, 76.2, 80, 90, 100]) for (const s of [7, 8, 8.5, 10, 12, 15]) {
      const g = gridCells(s, d).cells; const mine = rowSlots(rowsOf(g), s); expect(mine).toHaveLength(g.length);
      const a = order(g), b = order(mine); a.forEach((c, i) => { expect(Math.abs(c.x - b[i].x)).toBeLessThan(0.01); expect(Math.abs(c.y - b[i].y)).toBeLessThan(0.01); });
    }
    expect(rowsOf(gridCells(10, 80).cells)).toEqual(R);
  });
  it('numbers run left to right, top to bottom, on what the eye sees', () => {
    for (const rows of [R, [3, 4, 5, 4, 3], [10, 10, 2], [1], [5, 6, 7, 6, 5]]) {
      const n = numberCells([...rowSlots(rows, 10)].reverse()); expect(n.map((c) => c.cell_no)).toEqual(n.map((_, i) => i + 1));
      expect(order(n).map((c) => c.cell_no)).toEqual(n.map((_, i) => i + 1));
      expect(new Set(n.map((c) => `${c.row}-${c.col}`)).size).toBe(n.length);
    }
  });
  it('a row of 4 between rows of 5 sits half a place in, and the CSS grid draws it so', () => {
    const s = rowSlots([5, 4, 5], 10); expect(s[5].x - s[0].x).toBeCloseTo(5.25);
    const h = halfCols(s); expect(h.at(s[0]).gridColumn).toBe('1 / span 2'); expect(h.at(s[5]).gridColumn).toBe('2 / span 2'); expect(h.cols).toBe(10); expect(h.rows).toBe(3);
    const old = [{ row: 2, col: 3 }, { row: 2, col: 4 }, { row: 3, col: 3 }]; const o = halfCols(old); expect(o.at(old[1])).toEqual({ gridColumn: '3 / span 2', gridRow: 1 }); expect(o.at(old[2]).gridRow).toBe(2);
  });
  it('switched-off places have no number', () => {
    const l = { rows: [3, 3], size: 10, off: ['1-1', '2-3'] }; const a = numberCells(activeSlots(l)); expect(a).toHaveLength(4); expect(slotKey(a[0], l.rows)).toBe('1-2');
  });
  it('a row takes up to 60 pieces, a holder 40 rows; no holder-circle rule (owner 24-12-2026)', () => {
    expect(MAX_IN_ROW).toBe(60); expect(roomForRow(Array(39).fill(6))).toBe(true); expect(roomForRow(Array(40).fill(6))).toBe(false);
  });
});

describe('moving pieces', () => {
  const at = (cs: { row: number; col: number; piece_id: string }[], id: string) => cs.find((c) => c.piece_id === id)!;
  it('a taken place swaps, a free place moves; numbers stay on the places', () => {
    const l = { rows: R, size: 10 }; const cs = fill(R).slice(0, 31); const s = rowSlots(R, 10);
    const sw = fillHolder(movePiece(cs, cs[6], s[2]), l).placed; expect(sw.find((c) => c.cell_no === 3)!.piece_id).toBe('p7'); expect(sw.find((c) => c.cell_no === 7)!.piece_id).toBe('p3');
    expect(sw.filter((c) => ![3, 7].includes(c.cell_no)).every((c) => c.piece_id === `p${c.cell_no}` && c.height === c.cell_no)).toBe(true);
    const mv = fillHolder(movePiece(cs, cs[0], s[31]), l).placed; expect(mv.find((c) => c.cell_no === 32)!.piece_id).toBe('p1'); expect(mv.some((c) => c.cell_no === 1)).toBe(false); expect(mv).toHaveLength(31);
  });
  it('− / + on a row keeps every other piece where it is, and drops none', () => {
    const cs = fill(R); const next = [4, 6, 5, 6, 6, 5]; const out = fillHolder(refitRows(cs, R, next, 10), { rows: next, size: 10 });
    expect(out.placed).toHaveLength(32); expect(out.overflow).toHaveLength(0); expect(new Set(out.placed.map((c) => c.piece_id)).size).toBe(32);
    for (const id of ['p1', 'p4', 'p5', 'p10', 'p17', 'p28']) expect(at(out.placed, id).row).toBe(at(cs, id).row);
    const less = [4, 6, 6, 6, 6, 3]; expect(fillHolder(refitRows(cs, R, less, 10), { rows: less, size: 10 }).overflow).toHaveLength(1);
  });
  it('auto-place inside the rows: shortest in the centre, tallest at the edge', () => {
    const rows = [3, 5, 5, 3]; const slots = numberCells(rowSlots(rows, 10)); const out = autoArrange(Array.from({ length: 16 }, (_, i) => ({ height: 5 - i * 0.1 })), 10, 80, slots)!;
    const far = (c: { x: number; y: number }) => Math.round(Math.hypot(c.x, c.y) * 100); const byH = [...out].sort((a, b) => a.height - b.height);
    byH.forEach((c, i) => { if (i) expect(far(c)).toBeGreaterThanOrEqual(far(byH[i - 1])); }); expect(out.map((c) => c.cell_no)).toEqual(slots.map((s) => s.cell_no));
    expect(autoArrange(Array.from({ length: 17 }, () => ({ height: 1 })), 10, 80, slots)).toBeNull();
  });
});

describe('a saved holder', () => {
  it('uses the saved mm; an old batch is worked out from row and column and never runs off the holder', () => {
    expect(placeCells([{ row: 1, col: 1, x: -5, y: 3 }], { seed_size: 10, holder_size: 80 }).cells[0]).toMatchObject({ x: -5, y: 3 });
    const old = gridCells(10, 80).cells.map(({ row, col }) => ({ row, col })); const p = placeCells(old, { seed_size: 10, holder_size: 80 }); expect(p.D).toBe(80); expect(p.cells.every((c) => Math.hypot(c.x, c.y) <= 40)).toBe(true);
    const off = placeCells(old, { seed_size: 10, holder_size: 64 }); const xs = off.cells.map((c) => c.x); expect(Math.min(...xs)).toBeCloseTo(-Math.max(...xs));
    expect(placeCells([{ row: 3, col: 10 }], { seed_size: null, holder_size: null }).size).toBeGreaterThan(0);
  });
  it('free places: the own rows with mm, or the old square grid', () => {
    const l = { rows: [2, 2], size: 10 }; expect(freeSlots([{ row: 1, col: 1 }], { seed_size: 10, layout: l }, [])).toHaveLength(3);
    expect(freeSlots([{ row: 1, col: 1 }], { seed_size: 10 }, [{ row: 1, col: 1 }, { row: 1, col: 2 }])).toEqual([{ row: 1, col: 2 }]);
  });
  it('a draft typed on older numbers has another key', () => { expect(verKey('a', { layout_version: 0 })).toBe('a'); expect(verKey('a', { layout_version: 2 })).toBe('a:v2'); });
});

describe('defects by piece', () => {
  const row = (id: string, at: string, cells: Record<string, string[]>, defects: Record<string, number> = {}): DefectRow => ({ id, at, by: 'Op', defects, cells, note: null });
  const log = [row('1', '2026-12-20T05:00:00Z', { dots: ['a', 'b'] }), row('2', '2026-12-21T05:00:00Z', { crack: ['a'], dots: ['a'] }), row('3', '2026-12-21T06:00:00Z', { any: ['c'] }, { cloud: 2 })];
  it('all reports of the cycle add up on the piece, serious first', () => {
    const s = pieceStates({ defect_log: log }); expect(s.get('a')).toMatchObject({ now: ['crack', 'dots'], tone: 'red' }); expect(s.get('a')!.seen).toHaveLength(3); expect(s.get('b')!.tone).toBe('amber'); expect(tagText(s.get('a')!.now)).toBe('CR+1'); expect(tagText(s.get('c')!.now)).toBe('!');
  });
  it('"not there" takes out what was reported before it, stays in the history, and a later report counts again', () => {
    const c = { cell_id: 'a', defect: 'dots', at: '2026-12-21T05:00:00+00:00', by: 'SI', note: null };
    const s = pieceStates({ defect_log: log, defect_clears: [c] }).get('a')!; expect(s.now).toEqual(['crack']); expect(s.seen.filter((x) => x.cleared)).toHaveLength(2);
    expect(pieceStates({ defect_log: [...log, row('4', '2026-12-22T05:00:00Z', { dots: ['a'] })], defect_clears: [c] }).get('a')!.now).toContain('dots');
  });
  it('a count without a piece is still shown', () => expect(unplaced({ defect_log: log }).map((x) => x.text)).toEqual(['2 Cloud']));
});

describe('what this phone shows before the server answers', () => {
  const cell = (n: number, col: number) => ({ id: `c${n}`, cell_no: n, row: 1, col, piece_type: 'seed', piece_no: `S${n}`, start_weight: 1, start_width: 10, start_height: 2 });
  const floor = (state: string, cycle: unknown) => ({ machines: [{ id: 'm1', code: 'PE01', state, checklist_done: [], runs_this_month: 0, cycle, batch: { id: 'b1', batch_no: 'P1', status: 'growing', cells_no: 0, seed_size: 10, holder_size: 80, total_pieces: 2, total_weight: 2, cycles_done: 1, cells: [cell(1, 3), cell(2, 4)], now_heights: { 1: 3.1, 2: 3.2 }, last_cycle: { cycle_no: 1, output: 'pieces' } } }], batches: [], molies: [], checklist_steps: [] }) as unknown as Floor;
  const item = (kind: string, payload: object, status = 'pending') => ({ op_id: 'o', kind, payload, status, device_time: '2026-12-22T05:00:00Z', person_id: 'p' }) as never;
  it('a defect report still in the outbox is on the piece at once', () => {
    const f = project(floor('operational', { id: 'y', cycle_no: 1, start_at: '2026-12-22T00:00:00Z', defect_log: [] }), [item('defect.report', { report_id: 'r', machine_id: 'm1', defects: { dots: 1 }, defect_cells: { dots: [2] }, cells: [1, 2] })]);
    const s = pieceStates(f.machines[0].cycle); expect(s.get('c2')).toMatchObject({ now: ['dots'], tone: 'amber' }); expect(s.get('c2')!.seen[0].waiting).toBe(true); expect(s.get('c1')!.now).toEqual(['any']);
  });
  it('a piece added at Start cycle takes its place in the order and every height stays with its piece', () => {
    const f = project(floor('available', null), [item('cycle.start', { cycle_id: 'y', machine_id: 'm1', batch_id: 'b1', start_at: '2026-12-22T05:00:00Z', hold: [], add: [{ row: 1, col: 1, piece_type: 'seed', piece_id: 'n', piece_no: 'NEW', start: 9, weight: 1, width: 10 }] })]);
    const m = f.machines[0]; expect(m.batch!.cells.map((c) => [c.cell_no, c.piece_no, m.cycle!.start_heights![String(c.cell_no)]])).toEqual([[1, 'NEW', 9], [2, 'S1', 3.1], [3, 'S2', 3.2]]);
  });
});

describe('saved copies from before 0153, or half filled (PEARL-CVD-S, 23-12-2026)', () => {
  const bad = <T,>(x: unknown) => x as T;
  it('a layout without rows gives no places instead of a crash', () => {
    for (const l of [null, undefined, {}, { rows: null, size: 10 }, { size: 10, off: null }, 1766475416283]) { expect(activeSlots(bad(l))).toEqual([]); expect(fillHolder([{ row: 1, col: 1, x: 0, y: 0 }], bad(l))).toMatchObject({ slots: [], placed: [], overflow: [{ row: 1 }] }); }
    expect(rowSlots(bad(undefined), 10)).toEqual([]); expect(freeSlots([], { seed_size: 10, layout: bad({ rows: null, size: 10 }) }, [{ row: 1, col: 1 }])).toEqual([{ row: 1, col: 1 }]);
    expect(placeCells([{ row: 1, col: 1 }], { seed_size: null, holder_size: null }).cells).toHaveLength(1); expect(placeCells([], { seed_size: 10, holder_size: 80, layout: bad({}) }).cells).toEqual([]);
  });
  it('defects missing, null or of another shape show nothing instead of a crash', () => {
    for (const c of [null, undefined, {}, { defect_log: null, defect_clears: null }, { defect_log: [null] }, { defect_log: [{ id: 'a', at: null, cells: null, defects: null }] }, { defect_log: [{ id: 'a', at: null, cells: { dots: null, crack: 3 } }] }, { defect_log: [{ id: 'a', cells: [1, 2] }] }]) { expect(pieceStates(bad(c)).size).toBe(0); expect(unplaced(bad(c))).toEqual([]); }
    expect(pieceStates(bad({ defect_log: [{ id: 'a', cells: { dots: ['x'] } }, { id: 'b', at: '2026-12-23T00:00:00Z', cells: { crack: ['x'] } }] })).get('x')?.now).toEqual(['crack', 'dots']);
  });
});

describe('the drawing keeps every piece inside the moly (owner 24-12-2026)', () => {
  // PE08: 54 pieces of 10 mm in rows 4-6-7-8-8-8-7-6 on a 90 mm moly, saved before pieces had a place in mm
  const cells = [[3, 6], [2, 7], [2, 8], [1, 8], [1, 8], [1, 8], [2, 8], [2, 7]].flatMap(([a, z], row) => Array.from({ length: z - a + 1 }, (_, k) => ({ row, col: a + k, cell_no: row * 10 + k })));
  const p = placeCells(cells, { seed_size: 10, holder_size: 90 });
  const inside = (cs: { x: number; y: number }[], size: number, D: number) => cs.every((c) => Math.hypot(Math.abs(c.x) + size / 2, Math.abs(c.y) + size / 2) < drawnRadius(cs, size, D));
  it('54 pieces of 10 mm on a 90 mm moly: the saved Ø stays 90, the drawing is a little smaller so all are inside', () => {
    expect(cells).toHaveLength(54); expect(p).toMatchObject({ D: 90, size: 10, known: true }); expect(inside(p.cells, p.size, p.D)).toBe(true);
    const r = drawnRadius(p.cells, p.size, p.D); expect(r).toBeGreaterThan(45); expect(r).toBeLessThan(45 * 1.15);
  });
  it('each row sits in the middle', () => { for (const y of new Set(p.cells.map((c) => c.y))) { const xs = p.cells.filter((c) => c.y === y).map((c) => c.x); expect(Math.min(...xs) + Math.max(...xs)).toBeCloseTo(0, 5); } });
  it('a layout with room is drawn at its real size; any row count stays inside', () => {
    expect(drawnRadius(rowSlots(R, 10), 10, 90)).toBe(45); for (const rows of [[12], [7, 7, 7, 7, 7, 7], [2, 9, 2]]) expect(inside(rowSlots(rows, 10), 10, 64)).toBe(true); });
});
