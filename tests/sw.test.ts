// public/sw.js run against a small pretend browser: the saved page opens first, and a new version never leaves a phone on old code.
import fs from 'node:fs';
import vm from 'node:vm';
import { beforeEach, describe, expect, it } from 'vitest';
import { LIVE_KEY, PAGES_CACHE } from '../src/lib/freshPage';

const O = 'https://pearllgd.com';
type Store = Map<string, Response>;
let caches: Map<string, Store>; let live: string; let net: 'ok' | 'down' | 'hang'; let asked: string[]; let on: Record<string, (e: unknown) => void>; let slow: number; let skipped: boolean;
const urlOf = (r: string | { url: string }) => new URL(typeof r === 'string' ? r : r.url, O).href;
const html = (b: string) => `<html><head><meta name="pearl-build" content="${b}"/></head><script src="/_next/static/chunks/${b}.js"></script><script>self.x=["/_next/static/chunks/shared.js\\"]</script></html>`;
const rsc = (b: string) => `0:{"P":null}\n1:["$","meta","0",{"name":"pearl-build","content":"${b}"}]`;
/** the site: serves only the live version's code, like Cloudflare after a deploy */
const fetchSite = async (r: string | { url: string; cache?: string }, init?: { cache?: string }): Promise<Response> => {
  const u = new URL(urlOf(r)); asked.push(`${u.pathname} ${init?.cache ?? (typeof r === 'string' ? '' : r.cache) ?? ''}`);
  if (net === 'hang') return new Promise(() => {});
  if (net === 'down') throw new TypeError('Load failed');
  if (u.pathname.startsWith('/_next/static/')) return new RegExp(`/(${live}|shared)\\.js$`).test(u.pathname) ? new Response('code') : new Response('no', { status: 404 });
  if (typeof r !== 'string' && (r as { headers?: Headers }).headers?.get?.('RSC')) return new Response(rsc(live), { headers: { 'content-type': 'text/x-component' } });
  return new Response(html(live), { headers: { 'content-type': 'text/html', 'content-encoding': 'gzip' } });
};
const cache = (name: string) => {
  const m = caches.get(name) ?? caches.set(name, new Map()).get(name)!;
  const put = async (k: string | { url: string }, v: Response) => { m.set(urlOf(k), v); };
  return { put, match: async (k: string | { url: string }) => m.get(urlOf(k))?.clone(), addAll: async (ks: (string | { url: string })[]) => { await Promise.all(ks.map(async (k) => { const r = await fetchSite(k); if (!r.ok) throw new Error('addAll'); await put(k, r); })); } };
};
const cacheApi = { open: async (n: string) => cache(n), keys: async () => [...caches.keys()], delete: async (n: string) => caches.delete(n),
  match: async (k: string | { url: string }) => { for (const n of caches.keys()) { const r = await cache(n).match(k); if (r) return r; } } };

function start() {
  on = {};
  const self = { location: { origin: O }, clients: { claim: async () => {} }, skipWaiting: async () => { skipped = true; }, addEventListener: (t: string, f: (e: unknown) => void) => { on[t] = f; } };
  // time runs fast: 1 s = 10 ms
  vm.runInNewContext(fs.readFileSync('public/sw.js', 'utf8'), { self, caches: cacheApi, fetch: fetchSite, Response, Headers, URL, Promise, Set, Error, console,
    Request: class { url: string; cache?: string; constructor(u: string, i?: { cache?: string }) { this.url = new URL(u, O).href; this.cache = i?.cache; } }, setTimeout: (f: () => void, ms: number) => setTimeout(f, ms / 100) });
}
async function send(type: string, req?: object) {
  const waits: Promise<unknown>[] = []; let answer: Promise<Response> | undefined; const t0 = Date.now();
  on[type]({ request: req, waitUntil: (p: Promise<unknown>) => waits.push(p), respondWith: (p: Promise<Response>) => { answer = p; } });
  const res = await answer; slow = Date.now() - t0;
  const settled = Promise.race([Promise.allSettled(waits), new Promise((ok) => setTimeout(ok, 50))]);
  return { res, settled };
}
const open = async (path: string) => { const { res, settled } = await send('fetch', { url: O + path, method: 'GET', mode: 'navigate', headers: new Headers() }); const t = await res!.text(); await settled; return /content="([^"]+)"/.exec(t)?.[1]; };
const file = async (path: string) => { const { res, settled } = await send('fetch', { url: O + path, method: 'GET', mode: 'cors', headers: new Headers() }); await settled; return res!; };

beforeEach(async () => { caches = new Map(); live = 'v1'; net = 'ok'; asked = []; skipped = false; start(); await send('install').then((x) => x.settled); await new Promise((ok) => setTimeout(ok, 20)); await send('activate').then((x) => x.settled); });

describe('service worker', () => {
  it('install finishes and saves the tabs with their code', () => { expect(skipped).toBe(true); expect(caches.get(PAGES_CACHE)?.has(`${O}/laser`)).toBe(true); });
  it('opens a saved page at once, also on a hanging or dead network, whatever its ?query', async () => {
    net = 'hang'; expect(await open('/machines?x=1')).toBe('v1'); expect(slow).toBeLessThan(20);
    net = 'down'; expect(await open('/')).toBe('v1');
  });
  it('checks the network behind the saved page, and the next opening is the new version with its code already saved', async () => {
    live = 'v2'; expect(await open('/')).toBe('v1'); net = 'down'; expect(await open('/')).toBe('v2');
    expect((await file('/_next/static/chunks/v2.js')).ok).toBe(true);
  });
  it('after a new version is seen, other pages of the old one ask the network first', async () => {
    live = 'v2'; await open('/'); expect(await open('/laser')).toBe('v2');
  });
  it('the app says a newer version is live (SwRegister): the reload gets it from the network, and offline the old page still opens', async () => {
    live = 'v2'; await cache(PAGES_CACHE).put(LIVE_KEY, new Response('v2')); expect(await open('/')).toBe('v2');
    await cache(PAGES_CACHE).put(LIVE_KEY, new Response('?')); net = 'down'; expect(await open('/')).toBe('v2');
  });
  it('a page whose code is not all saved is not opened first', async () => {
    for (const s of caches.values()) s.delete(`${O}/_next/static/chunks/v1.js`);
    live = 'v2'; expect(await open('/laser')).toBe('v2');
  });
  it('missing code of an old version is not saved, and makes the next opening ask the network', async () => {
    live = 'v2'; expect((await file('/_next/static/chunks/lazy-v1.js')).status).toBe(404); expect(await cacheApi.match('/_next/static/chunks/lazy-v1.js')).toBeUndefined();
    expect(await open('/laser')).toBe('v2');
  });
  it('a new version whose code cannot be fetched does not replace the saved page', async () => {
    const real = live; live = 'v2'; const p = send('fetch', { url: `${O}/`, method: 'GET', mode: 'navigate', headers: new Headers() }); live = 'v3'; const { res, settled } = await p; await res!.text(); await settled;
    const kept = await (await cache(PAGES_CACHE).match('/'))!.text(); const b = /content="([^"]+)"/.exec(kept)![1]; expect(await cacheApi.match(`/_next/static/chunks/${b}.js`)).toBeDefined(); expect(real).toBe('v1');
  });
  it('going back to an earlier version works like going forward', async () => { live = 'v2'; await open('/'); live = 'v1'; await open('/'); net = 'down'; expect(await open('/')).toBe('v1'); });
  it('weak signal: the saved old page opens after the 2.5 s wait', async () => { await cache(PAGES_CACHE).put(LIVE_KEY, new Response('v2')); net = 'hang'; expect(await open('/')).toBe('v1'); expect(slow).toBeGreaterThanOrEqual(20); });
  it('pages are always asked past the browser\'s own cache (30 days of stale-while-revalidate)', async () => {
    await open('/laser'); const pages = asked.filter((a) => !a.includes('.')); expect(pages.length).toBeGreaterThan(20); expect(pages.filter((a) => !a.endsWith(' no-store'))).toEqual([]);
  });
  // PEARL-CVD-S (23-12-2026): reading an old screen file loads old code into the new app, so an old one is never handed over
  const screen = async (path: string, extra: Record<string, string> = {}) => { const { res, settled } = await send('fetch', { url: `${O}${path}?_rsc=1`, method: 'GET', mode: 'cors', headers: new Headers({ RSC: '1', ...extra }) }); const t = await res!.text().catch(() => ''); await settled; return /"content":"([^"]+)"/.exec(t)?.[1]; };
  it('a saved screen file of the live version opens without the network', async () => { await open('/'); expect(await screen('/machines')).toBe('v1'); net = 'hang'; expect(await screen('/machines')).toBe('v1'); });
  it('a saved screen file of an older version is never given to the new app', async () => {
    await open('/'); await screen('/machines'); live = 'v2'; await open('/'); expect(await open('/')).toBe('v2');
    expect(await screen('/machines')).toBe('v2');
    // also when it was saved again late by a request of the old app
    await cache('pearl-rsc-v3').put('/machines?rsc', new Response(rsc('v1'), { headers: { 'content-type': 'text/x-component' } }));
    expect(await screen('/machines')).toBe('v2');
    await cache('pearl-rsc-v3').put('/machines?rsc', new Response(rsc('v1'))); net = 'down'; await expect(screen('/machines')).rejects.toThrow();   // Next.js then opens the saved page in full
  });
  it('screen files are always checked with the site, not taken from the browser\'s own 30-day copy', async () => {
    asked = []; await screen('/machines'); await screen('/machines', { 'Next-Router-Segment-Prefetch': '/_tree' }); expect(asked).toEqual(['/machines no-cache', '/machines no-cache']);
  });
  it('never touches the API', async () => { expect((await send('fetch', { url: `${O}/api/db/rest/v1/x`, method: 'GET', headers: new Headers() })).res).toBeUndefined(); });
});
