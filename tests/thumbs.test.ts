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

const { resolvePhotos, _resetThumbsForTests } = await import('../src/lib/thumbs');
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
