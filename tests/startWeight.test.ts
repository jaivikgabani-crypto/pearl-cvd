import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { OutboxItem } from '../src/lib/db';
import { type Batch, type Floor, loadedWeight, type Machine, project } from '../src/lib/floor';
import { readWeight, weightOff, weightPayload, weightWarning } from '../src/lib/startWeight';

describe('total starting weight (0160)', () => {
  it('warns only when more than 5 % off, both ways', () => {
    expect(weightWarning(100, 100)).toBeNull();
    expect(weightWarning(105, 100)).toBeNull();      // exactly 5 %
    expect(weightWarning(1.05, 1)).toBeNull();       // 5.000000000000004 % in floats
    expect(weightWarning(95, 100)).toBeNull();
    expect(weightWarning(105.01, 100)).toMatch(/^5\.0 % more than calculated \(100\.00 ct\)/);
    expect(weightWarning(94.9, 100)).toMatch(/^5\.1 % less than calculated/);
    expect(weightWarning(200, 100)).toContain('You can still save');
    expect(weightOff(110, 100)).toBeCloseTo(10);
  });
  it('has nothing to compare without a typed or a calculated weight', () => {
    expect(weightWarning(null, 100)).toBeNull(); expect(weightWarning(5, null)).toBeNull(); expect(weightWarning(5, 0)).toBeNull();
  });
  it('pieces not weighed on their own: more than the known part is expected, less is odd', () => {
    expect(weightWarning(20, 10, 3)).toBeNull();
    expect(weightWarning(9.9, 10, 3)).toMatch(/^Less than the pieces already weighed \(10\.00 ct\)/);
  });
  it('sends the key only for a real weight, so an empty box is the same as an older phone', () => {
    expect(weightPayload('start_weight', '12.3456')).toEqual({ start_weight: 12.346 });
    expect(weightPayload('total_weight', ' 40 ')).toEqual({ total_weight: 40 });
    for (const t of ['', '  ', '0', '0.0001', '-4', '.', '1.2.3']) { expect(weightPayload('start_weight', t)).toEqual({}); expect(readWeight(t)).toBeNull(); }
  });
  it('Make a batch always sends the total and the checked heights (0184), Start cycle what was typed', () => {
    expect(fs.readFileSync('src/components/floor/LoadBatch.tsx', 'utf8')).toMatch(/act\('batch\.load', \{[^\n]*total_weight: typed, heights_checked: true, \.\.\.packetsPayload\(/);
    expect(fs.readFileSync('src/components/floor/StartCycle.tsx', 'utf8')).toMatch(/act\('cycle\.start', \{[^\n]*\.\.\.weightPayload\('start_weight', startW\)/);
  });
});

describe('the phone shows the weight before the server answers', () => {
  const m = { id: 'm1', code: 'PE05', state: 'available', checklist_done: [], batch: null, cycle: null, runs_this_month: 0 } as unknown as Machine;
  const floor = { machines: [m], batches: [], recipes: [], molies: [], checklist_steps: [], reasons: [], colors: [], stress: [] } as unknown as Floor;
  const it0 = (kind: string, payload: object) => ({ client_id: kind + JSON.stringify(payload).length, kind, payload, device_time: '2026-12-24T05:00:00Z', status: 'pending' }) as unknown as OutboxItem;
  const cells = [1, 2].map((n) => ({ cell_no: n, row: 4, col: 3 + n, piece_type: 'seed', piece_id: `p${n}`, piece_no: `S${n}`, start_weight: 1, start_height: 1 }));
  const load = (x = {}) => it0('batch.load', { batch_id: 'b', machine_id: 'm1', cells, ...x }); const start = (x = {}) => it0('cycle.start', { cycle_id: 'c', machine_id: 'm1', start_at: '2026-12-24T05:00:00Z', ...x });
  const ct = (items: OutboxItem[]) => project(floor, items).machines[0].cycle?.weight_entering;
  it('start_weight, else the total typed at the batch, else the pieces', () => {
    expect(ct([load({ total_weight: 2.2 }), start({ start_weight: 2.3 })])).toBe(2.3);
    expect(ct([load({ total_weight: 2.2 }), start()])).toBe(2.2);
    expect(ct([load(), start()])).toBe(2);   // queued by an older phone: neither key
  });
  it('loadedWeight: server figure first, null when nothing is known (not 0)', () => {
    const b = { weight_now: 3.2, total_weight: 3, cells } as unknown as Batch;
    expect(loadedWeight(b)).toBe(3.2); expect(loadedWeight({ ...b, weight_now: null })).toBe(3); expect(loadedWeight({ ...b, weight_now: null, total_weight: 0 })).toBe(2);
    expect(loadedWeight({ ...b, weight_now: null, total_weight: 0, cells: [] })).toBeNull();
  });
});
