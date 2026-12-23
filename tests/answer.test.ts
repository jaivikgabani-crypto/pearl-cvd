// Small server answers kept on the phone (owner 23-12-2026): the next opening draws from the copy, and the server is asked again behind it.
import 'fake-indexeddb/auto';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

let n = 0; let db: typeof import('../src/lib/db'); let lib: typeof import('../src/lib/answer');
const ok = (data: unknown) => vi.fn(() => Promise.resolve({ data, error: null }));
const first = (key: string) => { let got: unknown; renderToString(createElement(() => { got = lib.useAnswer(key, ok(null)).data; return null; })); return got; };
beforeEach(async () => {
  vi.resetModules(); vi.stubGlobal('navigator', { onLine: true });
  db = await import('../src/lib/db'); db._setDbForTests(new db.PearlDB(`answer-${n++}`)); lib = await import('../src/lib/answer');
});
describe('answers kept on the phone', () => {
  it('nothing at first, the kept answer on the next first draw, and a copy in the phone storage', async () => {
    expect(first('z')).toBeNull();
    expect(await lib.refreshAnswer('z', ok({ a: 1 }))).toBeNull(); expect(first('z')).toEqual({ a: 1 });
    await vi.waitFor(async () => expect(await db.kvGet('z')).toEqual({ a: 1 }));
  });
  it('a refusal keeps the last good answer', async () => {
    await lib.refreshAnswer('z', ok([1]));
    expect(await lib.refreshAnswer('z', () => Promise.resolve({ data: null, error: { message: 'NOT_ALLOWED' } }))).toBe('NOT_ALLOWED'); expect(first('z')).toEqual([1]);
  });
  it('getting ready asks the server only when the phone has no copy, and never offline', async () => {
    const ask = ok([2]); await db.kvSet('z', [1]);
    await lib.warmAnswer('z', ask); expect(ask).not.toHaveBeenCalled(); expect(first('z')).toEqual([1]);
    vi.stubGlobal('navigator', { onLine: false }); await lib.warmAnswer('y', ask); expect(ask).not.toHaveBeenCalled();
    vi.stubGlobal('navigator', { onLine: true }); await lib.warmAnswer('y', ask); expect(ask).toHaveBeenCalledTimes(1); expect(first('y')).toEqual([2]);
  });
});
