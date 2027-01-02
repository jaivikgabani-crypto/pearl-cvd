import { describe, expect, it } from 'vitest';
import { isWrite } from '../src/lib/changed';
import { type Facts, originSteps } from '../src/lib/pieceOrigin';
import { bandOf } from '../src/lib/runFeed';
import { outOfBand, paramRows, type Reading } from '../src/lib/runInsight';

const at = (ref_power: number) => ({ id: String(Math.random()), taken_at: '2027-01-01T00:00:00Z', ref_power }) as unknown as Reading;
const usual = [36, 36, 37, 37, 37.2, 36.5].map(at);

describe('reflected power is a ceiling only', () => {
  it('0 W and anything under the usual is never out', () => {
    for (const w of [0, 1, 20, 36]) {
      expect(paramRows([at(w)], usual).find((r) => r.key === 'ref_power')!.out).toBeNull();
      expect(bandOf(usual)('ref_power', w, 5).out).toBeNull();
    }
    expect(outOfBand('ref_power', 0, { lo: -20, hi: -10 }, 5)).toBeNull();
  });
  it('well above the usual still triggers', () => {
    expect(paramRows([at(80)], usual).find((r) => r.key === 'ref_power')!.out).toBe('high');
    expect(bandOf(usual)('ref_power', 80, 5).out).toBe('high');
  });
  it('other values keep both sides', () => expect(outOfBand('temp', 800, { lo: 900, hi: 950 }, 5)).toBe('low'));
});

const empty: Facts = { seeds: [], blocks: [], removed: [], blockNos: {}, cells: [], batches: [], polished: [], boxes: [] };
const cell = (batch_id: string, id: string, created_at: string, o = {}) => ({ batch_id, seed_id: id, block_id: null, created_at, from_box_id: null, added_at_cycle: 1, ...o });

describe('piece origin', () => {
  const here = { batchId: 'now', done: 0 };
  it('sliced, with its parent block', () => expect(originSteps('s1', { ...empty, seeds: [{ id: 's1', origin: 'slice', from_block_id: 'b1', purchase_id: null }], blockNos: { b1: 'B22095' } }, here))
    .toEqual([{ label: 'From Slicing', piece: 'B22095' }]));
  it('seed removed, with its parent block', () => expect(originSteps('s1', { ...empty, removed: [{ seed_id: 's1', block_id: 'b1' }], blockNos: { b1: 'B1' } }, here)[0])
    .toEqual({ label: 'From Seed Remove', piece: 'B1' }));
  it('bought', () => expect(originSteps('s1', { ...empty, seeds: [{ id: 's1', origin: null, from_block_id: null, purchase_id: 'p' }] }, here)).toEqual([{ label: 'Purchase' }]));
  it('a trial run, then polish, newest first', () => {
    const f = { ...empty, cells: [cell('t', 's1', '2026-12-01T00:00:00Z'), cell('now', 's1', '2026-12-20T00:00:00Z')], batches: [{ id: 't', batch_no: 'P1', is_trial: true }],
      polished: [{ piece_id: 's1', received_at: '2026-12-10T00:00:00Z' }] };
    expect(originSteps('s1', f, here).map((s) => s.label)).toEqual(['From Polish', 'From Trial Run']);
    expect(originSteps('s1', f, here)[1].batch).toEqual({ id: 't', no: 'P1' });
  });
  it('polish after it came here is not its origin', () => expect(originSteps('s1', { ...empty, cells: [cell('now', 's1', '2026-12-01T00:00:00Z')], polished: [{ piece_id: 's1', received_at: '2026-12-10T00:00:00Z' }] }, here)).toEqual([]));
  it('the batch’s own earlier cycle, not for a piece added after it', () => {
    expect(originSteps('s1', { ...empty, cells: [cell('now', 's1', '2026-12-01T00:00:00Z')] }, { batchId: 'now', done: 1 })[0].label).toBe('Prior cycle C1 → C2');
    expect(originSteps('s1', { ...empty, cells: [cell('now', 's1', '2026-12-01T00:00:00Z', { added_at_cycle: 2 })] }, { batchId: 'now', done: 1 })).toEqual([]);
  });
});

describe('a save is noticed', () => {
  it('writes only', () => {
    expect(isWrite('https://x/api/db/rest/v1/rpc/sync_push', 'POST')).toBe(true);
    expect(isWrite('https://x/api/db/rest/v1/chocolates?id=eq.1', 'PATCH')).toBe(true);
    for (const [u, m] of [['https://x/api/db/rest/v1/rpc/floor_snapshot', 'POST'], ['https://x/api/db/rest/v1/rpc/work_draft_save', 'POST'], ['https://x/api/db/rest/v1/batches?id=eq.1', 'GET'], ['https://x/api/sb/auth/v1/token', 'POST']])
      expect(isWrite(u, m)).toBe(false);
  });
});
