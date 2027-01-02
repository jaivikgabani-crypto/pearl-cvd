import { afterEach, describe, expect, it, vi } from 'vitest';
import { DB_MAX_BODY, DB_REQ_HEADERS, DB_RES_HEADERS, DB_TIMEOUT_MS, dbUpstream, forwardDb, pickHeaders } from '../src/lib/dbProxy';

const BASE = 'https://ep-x.apirest.c-5.ap-southeast-1.aws.neon.tech/neondb';
describe('dbUpstream', () => {
  it('forwards rest/v1 paths with the query verbatim', () => {
    expect(dbUpstream(BASE, ['rest', 'v1', 'zones'], '?select=*&id=eq.1')).toBe(`${BASE}/rest/v1/zones?select=*&id=eq.1`);
    expect(dbUpstream(`${BASE}/`, ['rest', 'v1', 'rpc', 'floor_state'], '')).toBe(`${BASE}/rest/v1/rpc/floor_state`);
  });
  it('rejects other paths and path tricks', () => {
    for (const p of [[], ['rest'], ['auth', 'v1', 'token'], ['rest', 'v2', 'x'], ['rest', 'v1', '..', 'x'], ['rest', 'v1', 'a/b'], ['rest', 'v1', '.']])
      expect(dbUpstream(BASE, p, '')).toBeNull();
  });
  it('encodes segments', () => { expect(dbUpstream(BASE, ['rest', 'v1', 'a b'], '')).toBe(`${BASE}/rest/v1/a%20b`); });
});

describe('pickHeaders', () => {
  it('passes only the allowed request headers', () => {
    const h = pickHeaders(new Headers({ apikey: 'k', Authorization: 'Bearer t', Prefer: 'count=exact', 'X-Person-Session': 's', cookie: 'c', host: 'pearllgd.com' }), DB_REQ_HEADERS);
    expect([...h.keys()].sort()).toEqual(['apikey', 'authorization', 'prefer', 'x-person-session']);
  });
  it('passes the count / profile response headers and keeps no-store', () => {
    const out = pickHeaders(new Headers({ 'content-type': 'application/json', 'content-range': '0-9/42', 'set-cookie': 'x' }), DB_RES_HEADERS, new Headers({ 'Cache-Control': 'no-store' }));
    expect(out.get('content-range')).toBe('0-9/42'); expect(out.get('cache-control')).toBe('no-store'); expect(out.get('set-cookie')).toBeNull();
  });
});

describe('forwardDb', () => {
  const real = globalThis.fetch; afterEach(() => { globalThis.fetch = real; });
  const ask = (init?: RequestInit) => new Request('https://pearllgd.com/api/db/rest/v1/rpc/x?a=1', init);
  it('hands the answer over as it arrives, before it is complete', async () => {
    let finish!: () => void; const e = new TextEncoder();
    globalThis.fetch = vi.fn(async () => new Response(new ReadableStream({ start(c) { c.enqueue(e.encode('first')); finish = () => { c.enqueue(e.encode('last')); c.close(); }; } }), { headers: { 'content-type': 'application/json', 'set-cookie': 'x' } }));
    const res = await forwardDb(ask({ method: 'POST', body: '{}' }), BASE, ['rest', 'v1', 'rpc', 'x']); const r = res.body!.getReader();
    expect(new TextDecoder().decode((await r.read()).value)).toBe('first'); finish(); expect(new TextDecoder().decode((await r.read()).value)).toBe('last');
    expect(res.headers.get('cache-control')).toBe('no-store, no-cache, must-revalidate'); expect(res.headers.get('set-cookie')).toBeNull();
  });
  it('sends the body and query on, and keeps the status', async () => {
    let got = ''; globalThis.fetch = vi.fn(async (u, i) => { got = `${u} ${await new Response(i!.body as ReadableStream).text()}`; return new Response('{}', { status: 403 }); });
    expect((await forwardDb(ask({ method: 'POST', body: '{"p":1}' }), BASE, ['rest', 'v1', 'rpc', 'x'])).status).toBe(403); expect(got).toBe(`${BASE}/rest/v1/rpc/x?a=1 {"p":1}`);
  });
  it('database not reachable: a plain 502', async () => { globalThis.fetch = vi.fn(async () => { throw new TypeError('x'); }); expect((await forwardDb(ask(), BASE, ['rest', 'v1', 'x'])).status).toBe(502); });
});

describe('forwardDb limits (0210 PR)', () => {
  const real = globalThis.fetch; afterEach(() => { globalThis.fetch = real; vi.useRealTimers(); });
  const url = 'https://pearllgd.com/api/db/rest/v1/rpc/x';
  const path = ['rest', 'v1', 'rpc', 'x'];
  it('refuses a method the app never uses, without asking Neon', async () => {
    const f = vi.fn(); globalThis.fetch = f as unknown as typeof fetch;
    const r = await forwardDb(new Request(url, { method: 'PUT', body: 'x' }), BASE, path);
    expect(r.status).toBe(405); expect(f).not.toHaveBeenCalled();
  });
  it('refuses a body over the limit, whatever Content-Length says', async () => {
    const f = vi.fn(); globalThis.fetch = f as unknown as typeof fetch;
    const r = await forwardDb(new Request(url, { method: 'POST', body: new Uint8Array(DB_MAX_BODY + 1) }), BASE, path);
    expect(r.status).toBe(413); expect(f).not.toHaveBeenCalled();
  });
  it('answers 504 when Neon does not start answering in time', async () => {
    vi.useFakeTimers();
    globalThis.fetch = ((_u: string, i: RequestInit) => new Promise((_r, no) => i.signal!.addEventListener('abort', () => no(new Error('aborted'))))) as typeof fetch;
    const p = forwardDb(new Request(url), BASE, path);
    await vi.advanceTimersByTimeAsync(DB_TIMEOUT_MS + 1);
    expect((await p).status).toBe(504);
  });
});
