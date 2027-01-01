// iOS aborts the storage transaction in progress when the app goes to the background (Sentry PEARL-CVD-M): try once more.
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PearlDB, _setDbForTests, kvGet, kvSet } from '../src/lib/db';
import { counts, enqueue, itemsSince } from '../src/lib/outbox';

let n = 0; let d: PearlDB;
beforeEach(() => { d = new PearlDB(`abort-${n++}`); _setDbForTests(d); });
afterEach(() => { vi.restoreAllMocks(); });
const aborted = () => Dexie.Promise.reject(new Dexie.AbortError()) as never;

it('a read or save cut off once by the phone is done again', async () => {
  vi.spyOn(d.kv, 'put').mockImplementationOnce(aborted);
  await kvSet('laser', { a: 1 });
  vi.spyOn(d.kv, 'get').mockImplementationOnce(aborted);
  expect(await kvGet('laser')).toEqual({ a: 1 });
});
it('the waiting entries are read again too', async () => {
  await enqueue('ping', { i: 1 }, null);
  vi.spyOn(d.outbox, 'where').mockImplementationOnce(() => { throw new Dexie.AbortError(); });
  expect(await itemsSince(0)).toHaveLength(1);
  vi.spyOn(d.outbox, 'where').mockImplementationOnce(() => { throw new Dexie.AbortError(); });
  expect((await counts()).pending).toBe(1);
});
it('a second cut-off and any other error still come out', async () => {
  const get = vi.spyOn(d.kv, 'get').mockImplementation(aborted);
  await expect(kvGet('x')).rejects.toThrow('Transaction aborted'); expect(get).toHaveBeenCalledTimes(2);
  const put = vi.spyOn(d.kv, 'put').mockImplementation(() => Dexie.Promise.reject(new Dexie.QuotaExceededError('full')) as never);
  await expect(kvSet('x', 1)).rejects.toThrow('full'); expect(put).toHaveBeenCalledTimes(1);
});
