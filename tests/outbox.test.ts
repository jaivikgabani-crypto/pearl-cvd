import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { PearlDB, _setDbForTests } from '../src/lib/db';
import { conflictItems, counts, dismissConflict, enqueue, entityKeys, flush, itemsSince, retryConflict, settled, type PushFn } from '../src/lib/outbox';

let n = 0;
beforeEach(() => { _setDbForTests(new PearlDB(`test-${n++}`)); });

describe('offline outbox', () => {
  it('keeps entries while offline and sends them in order when back online', async () => {
    await enqueue('ping', { i: 1 }, null); await enqueue('ping', { i: 2 }, null); await enqueue('ping', { i: 3 }, null);
    const offline: PushFn = async () => { throw new Error('network down'); };
    expect((await flush(offline)).failed).toBe(true);
    expect((await counts()).pending).toBe(3);

    const seen: unknown[] = [];
    const online: PushFn = async (items) => { seen.push(...items.map((i) => (i.payload as { i: number }).i)); return items.map((i) => ({ client_id: i.client_id, status: 'applied' })); };
    const r = await flush(online);
    expect(r).toEqual({ sent: 3, conflicts: 0, failed: false });
    expect(seen).toEqual([1, 2, 3]);
    const c = await counts();
    expect(c.pending).toBe(0);
    expect(c.lastSync).toBeInstanceOf(Date);
  });
  it('rejected entries become conflicts and are never dropped', async () => {
    await enqueue('nonsense', {}, null);
    const push: PushFn = async (items) => items.map((i) => ({ client_id: i.client_id, status: 'conflict', error: 'UNKNOWN_KIND' }));
    expect((await flush(push)).conflicts).toBe(1);
    expect((await counts()).conflict).toBe(1);
  });
  it('a partial server response leaves the rest pending for retry (idempotent re-send)', async () => {
    const a = await enqueue('ping', {}, null); await enqueue('ping', {}, null);
    const push: PushFn = async () => [{ client_id: a, status: 'applied' }];
    const r = await flush(push);
    expect(r.failed).toBe(true);
    expect((await counts()).pending).toBe(1);
  });
  it('only one flush runs at a time', async () => {
    await enqueue('ping', {}, null);
    let calls = 0;
    const push: PushFn = async (items) => { calls++; await new Promise((s) => setTimeout(s, 20)); return items.map((i) => ({ client_id: i.client_id, status: 'applied' })); };
    await Promise.all([flush(push), flush(push), flush(push)]);
    expect(calls).toBe(1);
  });
  const ok: PushFn = async (items) => items.map((i) => ({ client_id: i.client_id, status: 'applied' }));
  it('a stuck photo holds only entries about the same batch / machine, not unrelated saves', async () => {
    await enqueue('cycle.start', { machine_id: 'm1', batch_id: 'b1', photos: [{ id: 'stuck' }] }, null);
    await enqueue('reading.add', { machine_id: 'm1' }, null);           // same machine: waits
    await enqueue('batch.load', { batch_id: 'b2', cells: [] }, null);   // unrelated: goes
    const sent: string[] = [];
    const push: PushFn = async (items) => { sent.push(...items.map((i) => i.kind)); return items.map((i) => ({ client_id: i.client_id, status: 'applied' })); };
    const r = await flush(push, 50, (it) => !((it.payload as { photos?: { id: string }[] }).photos ?? []).some((p) => p.id === 'stuck'));
    expect(sent).toEqual(['batch.load']);
    expect(r).toMatchObject({ sent: 1, waiting: 2 });
    expect((await counts()).pending).toBe(2);
  });
  it('entity keys: ids and pieces', () => {
    expect(entityKeys({ batch_id: 'b', cells: [{ piece_id: 'p1' }], block_ids: ['k1'], person_id: 'x' })).toEqual(['batch_id:b', 'piece:p1', 'piece:k1']);
  });
  it('dismissed conflicts are never replayed; retry sends them again', async () => {
    const a = await enqueue('batch.load', { batch_id: 'b' }, null);
    await flush(async (items) => items.map((i) => ({ client_id: i.client_id, status: 'conflict', error: 'duplicate key' })));
    expect((await conflictItems()).length).toBe(1);
    await retryConflict(a);
    expect((await counts())).toMatchObject({ pending: 1, conflict: 0 });
    expect((await flush(ok)).sent).toBe(1);
    const b = await enqueue('batch.load', { batch_id: 'c' }, null);
    await flush(async (items) => items.map((i) => ({ client_id: i.client_id, status: 'conflict', error: 'x' })));
    await dismissConflict(b);
    expect((await counts()).conflict).toBe(0);
    expect((await itemsSince(0)).map((i) => i.client_id)).toEqual([a]);
  });
  it('settled() resolves with the server outcome, or null on timeout', async () => {
    const a = await enqueue('batch.load', { batch_id: 'b' }, null);
    expect(await settled(a, 30)).toBeNull();
    const w = settled(a, 2000); await flush(ok);
    expect((await w)?.status).toBe('sent');
  });
});
