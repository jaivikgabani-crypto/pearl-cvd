// Tabs open at once (owner 22-12-2026): the first draw of a screen already holds the data kept in memory AND the entries still waiting on
// this phone. renderToString draws a component once and runs no effects, so what it shows is exactly that first draw.
import 'fake-indexeddb/auto';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn(); let online = true;
vi.mock('../src/lib/supabase', () => ({ supabase: () => ({ rpc }) }));
vi.mock('../src/lib/session', () => ({ useSession: () => ({ person: { personId: who }, boot: null }) }));
let who = 'p1';
const answers: Record<string, unknown> = {};
const tick = (ms = 0) => new Promise((ok) => setTimeout(ok, ms));
const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await tick(5); expect(ok()).toBe(true); };

let n = 0; let lib: { floor: typeof import('../src/lib/floor'); laser: typeof import('../src/lib/laser'); polish: typeof import('../src/lib/polish'); handover: typeof import('../src/lib/handover');
  outbox: typeof import('../src/lib/outbox'); db: typeof import('../src/lib/db') };
beforeEach(async () => {
  vi.resetModules(); rpc.mockReset(); online = true; who = 'p1';
  vi.stubGlobal('navigator', { get onLine() { return online; } });
  rpc.mockImplementation((name: string) => Promise.resolve(name in answers ? { data: structuredClone(answers[name]), error: null } : { data: null, error: { message: 'no' } }));
  const db = await import('../src/lib/db'); db._setDbForTests(new db.PearlDB(`tabs-${n++}`));
  lib = { db, outbox: await import('../src/lib/outbox'), floor: await import('../src/lib/floor'), laser: await import('../src/lib/laser'), polish: await import('../src/lib/polish'), handover: await import('../src/lib/handover') };
});

answers.floor_snapshot = { server_time: '2026-12-22T00:00:00Z', machines: [], batches: [], molies: [] };
answers.floor_pieces = { seeds: [['s1'], ['s2']], blocks: [], finished: [] };
answers.laser_snapshot = { pending: [], chocolates: [['c1'], ['c2']], operators: [], parties: [], machines: [], job_machines: {} };
answers.polish_board = { server_time: '2026-12-22T00:00:00Z', open: [{ id: 'j1' }, { id: 'j2' }], recent: [] };
answers.my_handovers = { me: 'p1', people: [], pending: [{ id: 'h1', kind: 'transfer', mine: true, to_id: 'p1' }, { id: 'h2', kind: 'transfer', mine: true, to_id: 'p1' }] };

/** the first draw of a screen that uses this hook */
const draw = <T,>(hook: () => T) => { let got!: T; renderToString(createElement(() => { got = hook(); return null; })); return got; };
const seeds = () => draw(lib.floor.useFloor).pieces?.seeds.map((r) => r[0]);

describe('first draw from memory', () => {
  it('floor: nothing before it is warm, the whole copy after', async () => {
    expect(draw(lib.floor.useFloor).floor).toBeNull();
    await lib.floor.warmFloor();
    expect(draw(lib.floor.useFloor).floor?.server_time).toBe('2026-12-22T00:00:00Z'); expect(seeds()).toEqual(['s1', 's2']);
  });
  it('floor: an entry made while no floor screen is open is already in the next first draw', async () => {
    await lib.floor.warmFloor();
    await lib.outbox.enqueue('laser.issue', { job_id: 'L1', pieces: [{ piece_id: 's1' }] }, null);
    await until(() => seeds()?.length === 1); expect(seeds()).toEqual(['s2']);
  });
  it('laser and polish: entries still on the phone are in the first draw', async () => {
    await Promise.all([lib.laser.warmLaser(), lib.polish.warmPolish()]);
    expect(draw(lib.polish.usePolish).board?.open).toHaveLength(2);
    await lib.outbox.enqueue('laser.issue', { job_id: 'L1', operation: 'x', person_id: 'o', pieces: [{ piece_id: 'c1', input_id: 'i1' }] }, null);
    await lib.outbox.enqueue('polish.cancel', { job_id: 'j1' }, null);
    await until(() => draw(lib.polish.usePolish).board?.open.length === 1);
    await until(() => draw(lib.laser.useLaser).issuedIds.has('c1'));
    expect(draw(lib.laser.useLaser).laser?.chocolates.map((c) => c[0])).toEqual(['c2']); expect(draw(lib.laser.useLaser).laser?.pending).toHaveLength(1);
  });
  it('hand-overs: a confirmed one stays hidden, and the next person never sees the last one\'s list', async () => {
    await lib.outbox.enqueue('handover.accept', { id: 'h1' }, null);
    await lib.handover.refreshHandovers('p1');
    expect(draw(lib.handover.useHandovers).mine.map((h) => h.id)).toEqual(['h2']);
    who = 'p2'; expect(draw(lib.handover.useHandovers).handovers).toBeNull();
  });
});

describe('phone storage', () => {
  it('shows fresh data before writing it, then saves the snapshot and its time together', async () => {
    await lib.floor.refreshFloor();
    expect(draw(lib.floor.useFloor).floor).not.toBeNull(); expect(await lib.db.kvGet('floor')).toBeUndefined();
    await tick(120);
    expect(await lib.db.kvGet('floor')).toMatchObject({ machines: [] }); expect(typeof await lib.db.kvGet('floor_asked')).toBe('number');
  });
  it('offline: opens from the saved copy with the waiting entries on top, and asks nothing', async () => {
    await lib.db.kvSet('floor', answers.floor_snapshot); await lib.db.kvSet('pieces', answers.floor_pieces); await lib.db.kvSet('floor_asked', 1);
    await lib.outbox.enqueue('laser.issue', { job_id: 'L1', pieces: [{ piece_id: 's1' }] }, null); online = false; rpc.mockClear();
    await lib.floor.warmFloor();
    expect(seeds()).toEqual(['s2']); expect(rpc).not.toHaveBeenCalled();
  });
  it('a saved copy read late never replaces a newer server answer', async () => {
    await lib.db.kvSet('floor', { ...answers.floor_snapshot as object, server_time: 'old' }); await lib.db.kvSet('pieces', { seeds: [['old']], blocks: [] });
    await Promise.all([lib.floor.warmFloor(), lib.floor.refreshFloor()]);
    expect(draw(lib.floor.useFloor).floor?.server_time).toBe('2026-12-22T00:00:00Z'); expect(seeds()).toEqual(['s1', 's2']);
  });
  it('warming a tab again does not ask the server again', async () => {
    await lib.laser.warmLaser(); await lib.laser.warmLaser(); expect(rpc.mock.calls.filter(([f]) => f === 'laser_snapshot')).toHaveLength(1);
  });
});
