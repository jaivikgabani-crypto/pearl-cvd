// Pages ready before they are tapped (owner 23-12-2026, screen recordings: the machine's run card, its photo and the piece came late)
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = []; let pages: unknown = null; let error: { message: string } | null = null;
const rows = [{ id: 'p1', entity_type: 'batch', entity_id: 'b1', storage_path: 'S/a.jpg', kind: 'plotting', taken_at: '2026-12-22T08:00:00Z' }];
const table = (name: string) => { const q: Record<string, unknown> = {}; for (const k of ['select', 'in', 'is', 'eq', 'order', 'limit']) q[k] = () => q;
  q.then = (ok: (v: unknown) => unknown) => { calls.push(name); return Promise.resolve({ data: name === 'photos' ? rows : [], error: null }).then(ok); }; return q; };
vi.mock('../src/lib/supabase', () => ({ supabase: () => ({ from: table, rpc: async (n: string) => { calls.push(n); return { data: pages, error }; } }) }));
vi.mock('../src/lib/photos', () => ({ photoLinks: async (ps: string[]) => { calls.push('links'); return Object.fromEntries(ps.map((p) => [p, `https://x/${p}`])); } }));
beforeEach(() => { calls.length = 0; error = null; pages = null; vi.resetModules(); vi.stubGlobal('navigator', { onLine: true }); });

describe('warmRuns', () => {
  it('one read for every machine, not asked again within 5 minutes', async () => {
    pages = { who: {}, reasons: {}, machines: [] }; const { warmRuns } = await import('../src/lib/runData');
    await Promise.all([warmRuns(), warmRuns()]); await warmRuns();
    expect(calls).toEqual(['run_pages']);
  });
  it('a refused read (0152 not applied) is no error and is asked again next time', async () => {
    error = { message: 'not found' }; const { warmRuns } = await import('../src/lib/runData');
    await warmRuns(); await warmRuns(); expect(calls).toEqual(['run_pages', 'run_pages']);
  });
  it('offline: asks nothing', async () => {
    vi.stubGlobal('navigator', { onLine: false }); const { warmRuns } = await import('../src/lib/runData');
    await warmRuns(); expect(calls).toEqual([]);
  });
});

describe('warmGalleries', () => {
  it('one photo read and one signing call for all; a strip already known is not asked again', async () => {
    const { warmGalleries } = await import('../src/lib/thumbs');
    await warmGalleries('batch', ['b1', 'b2', 'b1']); expect(calls).toEqual(['cycles', 'photos', 'links']);
    await warmGalleries('batch', ['b1', 'b2']); expect(calls).toHaveLength(3);
  });
});

describe('pieceSeen', () => {
  it('finds the tapped row by number or barcode; answers are kept per person', async () => {
    const { sawRow, seenRow, keepPage, keptPage } = await import('../src/lib/pieceSeen');
    sawRow({ type: 'seed', id: 'x', no: 'N1', code: 'S1', status: 'available', barcode: 'PEARL-1' });
    expect(seenRow('N1')?.id).toBe('x'); expect(seenRow('PEARL-1')?.id).toBe('x'); expect(seenRow('N2')).toBeUndefined();
    keepPage('p1', 'N1', { data: 1 }); expect(keptPage('p1', 'N1')).toEqual({ data: 1 }); expect(keptPage('p2', 'N1')).toBeUndefined();
  });
});
