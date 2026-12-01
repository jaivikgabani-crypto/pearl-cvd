import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { PearlDB, _setDbForTests } from '../src/lib/db';
import { counts, enqueue, flush, type PushFn } from '../src/lib/outbox';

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
});
