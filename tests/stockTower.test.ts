import { describe, expect, it } from 'vitest';
import { bestTab, listOf, molyCount, molyGroups, type MolyRow, molyState, TILES, tileOf, tileSum, type Tower, viewTotal } from '@/lib/stockTower';

const T = { tiles: { ok: { seed: { n: 5, ct: 1.5 }, block: { n: 2, ct: 3 }, chocolate: { n: 1, ct: 40 } } }, views: { stuck: { block: 3 }, nospec: { seed: 1, block: 1 } } } as unknown as Tower;
describe('stock strip', () => {
  it('moly tab: free of all that can be used', () => { expect(molyCount({ available: 134, in_use: 83 })).toBe('134/217'); expect(molyCount({ in_use: 2, scrapped: 5 })).toBe('0/2'); });
  it('every tile opens one list, and that list lights the same tile', () => {
    for (const [t] of TILES) for (const tab of ['seed', 'block', 'chocolate'] as const) { const l = listOf(t, tab); if (l) expect(tileOf(tab, l.status, l.view)).toBe(t); }
    expect(listOf('hold', 'chocolate')).toBeNull(); expect(tileOf('seed', 'scrapped', '')).toBeNull(); expect(tileOf('seed', 'all', 'stuck')).toBeNull();
  });
  it('sums pieces, chocolates and carats apart', () => { expect(tileSum(T, 'ok')).toEqual({ pcs: 7, ch: 1, ct: 44.5 }); expect(tileSum(null, 'ok')).toEqual({ pcs: 0, ch: 0, ct: 0 }); expect(viewTotal(T, 'nospec')).toBe(2); });
  it('stays on the tab that has some, else goes where they are', () => { const n = (v: 'stuck' | 'nospec') => (k: 'seed' | 'block' | 'chocolate') => T.views[v]?.[k] ?? 0; expect(bestTab('seed', n('nospec'))).toBe('seed'); expect(bestTab('seed', n('stuck'))).toBe('block'); expect(bestTab('seed', () => 0)).toBe('seed'); });
});
describe('moly register', () => {
  const m = (moly_no: string, status: string, cycles: number, free = false) => ({ id: moly_no, moly_no, status, cycles, free, diameter: Number(moly_no.split('/')[1]) }) as MolyRow;
  it('a moly marked in use without a batch is told apart', () => { expect([m('F/80/5/1', 'available', 0), m('F/80/5/1', 'in_use', 0), m('F/80/5/1', 'in_use', 0, true), m('F/80/5/1', 'scrapped', 0)].map(molyState)).toEqual(['free', 'batch', 'marked', 'out']); });
  it('groups by Ø, largest first, most used on top', () => {
    const g = molyGroups([m('F/64/5/1', 'available', 1), m('F/90/5/2', 'in_use', 2, true), m('F/90/5/1', 'in_use', 7)], (x) => x.diameter);
    expect(g.map((x) => [x.d, x.list.map((y) => y.moly_no), x.n('marked')])).toEqual([[90, ['F/90/5/1', 'F/90/5/2'], 1], [64, ['F/64/5/1'], 0]]);
  });
});
