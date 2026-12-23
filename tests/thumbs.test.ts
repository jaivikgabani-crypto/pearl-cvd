import { beforeEach, describe, expect, it, vi } from 'vitest';

// a tiny stand-in for the supabase query builder: from(table).select().in(col, vals)….is() → rows filtered by the .in() calls
type R = Record<string, unknown>;
const TABLES: Record<string, R[]> = {};
const calls: string[] = [];
vi.mock('../src/lib/supabase', () => ({
  supabase: () => ({
    from: (t: string) => {
      const filters: [string, unknown[]][] = [];
      const q = {
        select: () => q,
        in: (c: string, v: unknown[]) => { filters.push([c, v]); return q; },
        is: () => q,
        then: (ok: (x: { data: R[]; error: null }) => unknown) => { calls.push(t); return Promise.resolve({ data: (TABLES[t] ?? []).filter((r) => filters.every(([c, v]) => v.includes(r[c]))), error: null }).then(ok); },
      };
      return q;
    },
  }),
}));
vi.mock('../src/lib/photos', () => ({ photoLinks: async (ps: string[]) => Object.fromEntries(ps.map((p) => [p, `signed:${p}`])) }));

const { photoCaption, resolvePhotos, resultOrder, stripOrder, _resetThumbsForTests } = await import('../src/lib/thumbs');
const ph = (id: string, entity_type: string, entity_id: string, path: string, taken_at: string, kind = 'plotting') => ({ id, entity_type, entity_id, storage_path: path, kind, taken_at });

beforeEach(() => {
  _resetThumbsForTests(); calls.length = 0;
  TABLES.cycles = [{ id: 'c1', batch_id: 'b1' }];
  TABLES.chocolates = [{ id: 'ch1', batch_id: 'b1', origin_cycle_id: 'c1' }, { id: 'ch2', batch_id: 'b1', origin_cycle_id: 'c9' }];
  TABLES.photos = [
    ph('p1', 'batch', 'b1', 'S/layout.jpg', '2026-12-16T08:00:00Z'),
    ph('p2', 'cycle', 'c1', 'S/layout.jpg', '2026-12-16T09:00:00Z'),            // the layout copied into cycle 1: shown once
    ph('p3', 'cycle', 'c1', 'S/result.jpg', '2026-12-16T20:00:00Z', 'result'),
    ph('p4', 'seed', 's1', 'S/seed.jpg', '2026-12-10T08:00:00Z', 'piece'),
  ];
});

describe('resolvePhotos (row and header thumbnails)', () => {
  it('a batch: its layout and its cycles’ photos, newest first, the same file once', async () => {
    const r = await resolvePhotos([{ kind: 'batch', id: 'b1' }]);
    expect(r.get('batch:b1')!.map((x) => x.storage_path)).toEqual(['S/result.jpg', 'S/layout.jpg']);
  });
  it('a seed: its own photo; a piece with none: empty (the type badge shows)', async () => {
    const r = await resolvePhotos([{ kind: 'seed', id: 's1' }, { kind: 'block', id: 'k1' }]);
    expect(r.get('seed:s1')!.map((x) => x.id)).toEqual(['p4']);
    expect(r.get('block:k1')).toEqual([]);
  });
  it('a chocolate: the cycle that made it, else its batch', async () => {
    const r = await resolvePhotos([{ kind: 'chocolate', id: 'ch1' }, { kind: 'chocolate', id: 'ch2' }]);
    expect(r.get('chocolate:ch1')!.map((x) => x.storage_path)).toEqual(['S/result.jpg', 'S/layout.jpg']);
    expect(r.get('chocolate:ch2')!.map((x) => x.storage_path)).toEqual(['S/result.jpg', 'S/layout.jpg']);   // c9 has none → batch b1
  });
  it('asks the server once per item: a second ask is answered from memory', async () => {
    await resolvePhotos([{ kind: 'seed', id: 's1' }]); const n = calls.length;
    await resolvePhotos([{ kind: 'seed', id: 's1' }]);
    expect(calls.length).toBe(n);
  });
});

describe('result photos by side (owner 23-12-2026)', () => {
  const r = (id: string, kind: string, t: number, cycle_no: number | null = 1) => ({ id, kind, cycle_no, taken_at: `2026-12-20T0${t}:00:00Z` });
  it('growth side, seed side, sheet whatever order they were saved in', () => {
    expect(resultOrder([r('sheet', 'result_sheet', 1), r('seed', 'result_seed', 2), r('plot', 'plotting', 0), r('g2', 'result_growth', 4), r('g1', 'result_growth', 3)]).map((x) => x.id)).toEqual(['g1', 'g2', 'seed', 'sheet']);
  });
  it('photos from before the slots stay in the order taken', () => {
    expect(resultOrder([r('b', 'result', 2), r('a', 'result', 1)]).map((x) => x.id)).toEqual(['a', 'b']);
  });
  it('a strip is newest first, but a cycle never starts with its sheet, and no photo is lost', () => {
    const all = [r('plot', 'plotting', 0, null), r('g1', 'result_growth', 1), r('s1', 'result_seed', 2), r('sh1', 'result_sheet', 3), r('g2', 'result_growth', 4, 2), r('sh2', 'result_sheet', 5, 2)];
    expect(stripOrder(all).map((x) => x.id)).toEqual(['g2', 'sh2', 'g1', 's1', 'sh1', 'plot']);
    expect(stripOrder([r('old1', 'result', 1), r('old2', 'result', 2)]).map((x) => x.id)).toEqual(['old2', 'old1']);
  });
  it('readable names', () => {
    expect(['result_growth', 'result_seed', 'result_sheet', 'result', 'plotting'].map((kind) => photoCaption({ kind, cycle_no: 2, entity_type: 'cycle' })))
      .toEqual(['Growth side · Cycle 2', 'Seed side · Cycle 2', 'Sheet · Cycle 2', 'Result · Cycle 2', 'Plotting · Cycle 2']);
  });
});
