// Pearl CVD service worker: keeps the app shell available offline.
// Data entry offline is handled by IndexedDB + the outbox, not by this cache. Supabase calls are never cached here.
const CACHE = 'pearl-shell-v29';
// Saved pages (owner 22-12-2026: the app opens from the saved page at once, the network only checks for a newer one). One copy per screen,
// each with the build it belongs to (<meta name="pearl-build">). A page is opened from here first only when it is of the version last seen
// live AND every code file it names is saved too, so an old page never meets missing code. src/lib/freshPage.ts uses the same two names.
const PAGES = 'pearl-pages-v1';
const LIVE = '/__pearl-live';   // in PAGES: the build last seen live; '?' = unknown, ask the network first
// screen files (React Server Component payloads) for the in-app move between screens, one per page (owner 10-12-2026)
// v2 (21-12-2026): v1 was never dropped across versions; activate below removes every other pearl-shell-* / pearl-rsc-* cache
// v3 (23-12-2026): only a screen file of the live version is given to the app, see the fetch handler
const RSC = 'pearl-rsc-v3';
// a screen file with no saved copy waits at most this long (iPhone Home Screen app: a hung connection kept the move to /setup waiting for
// ever, floor 21-12-2026). On the error Next.js opens the page in full instead, which has its own 2.5 s fallback below.
const RSC_WAIT_MS = 8000;
const SHELL = ['/', '/machines', '/batch', '/batches', '/more', '/result', '/setup', '/admin', '/machine', '/sync', '/laser', '/utilities', '/help', '/scan', '/stock', '/piece', '/labels', '/purchase', '/hold', '/final', '/issue', '/polish', '/dashboard', '/maintenance', '/cylinders', '/challan', '/oldstock', '/boxes', '/transfers', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/logo.svg', '/logo-white.svg', '/logo-mark.svg', '/logo-mark-print.svg', '/apple-touch-icon.png', '/zxing_reader.wasm'];
// iPhone Safari refuses a page the service worker answers with a response that was redirected ("Response served by service worker has
// redirections"): the Home Screen app then shows nothing. Such a response is copied into a plain one before it is given or saved.
const plain = (res) => (res && res.redirected ? res.blob().then((b) => new Response(b, { status: res.status, statusText: res.statusText, headers: res.headers })) : res);
// the places in the bottom bar and their neighbours: their code is fetched with the new helper, so the first opening is instant as well
const TABS = ['/', '/machines', '/batches', '/laser', '/polish', '/stock', '/more', '/result', '/boxes', '/dashboard', '/machine'];
const find = (cache, key) => caches.open(cache).then((c) => c.match(key, { ignoreVary: true }));
const setLive = (build) => caches.open(PAGES).then((c) => c.put(LIVE, new Response(build)));
const buildOf = (html) => (/<meta name="pearl-build" content="([^"]+)"/.exec(html) || [])[1] || '';
const screenBuild = (rsc) => (/"pearl-build","content":"([^"]+)"/.exec(rsc) || [])[1] || '';   // the same mark inside a screen file
const liveBuild = () => find(PAGES, LIVE).then((r) => (r ? r.text() : ''));
const codeOf = (html) => [...new Set(html.match(/\/_next\/static\/[^"'\\\s<>()?#]+/g) || [])];
/** a saved page, and whether it can be opened without the network */
async function savedPage(path) {
  const res = await find(PAGES, path); if (!res) return null;
  const html = await res.clone().text(); const build = buildOf(html); const live = await find(PAGES, LIVE).then((r) => r && r.text());
  const whole = !!build && (await Promise.all(codeOf(html).map((u) => find(CACHE, u)))).every(Boolean);
  return { res: await plain(res), whole, current: whole && build === live };
}
/** save a page that came from the network: first every code file it names, then the page itself, so a half-saved version is never opened */
async function keepPage(path, res) {
  const html = await res.text(); const build = buildOf(html); if (!build) return;
  if (build !== await liveBuild()) await caches.delete(RSC);   // a new version: its app must not meet the old screen files
  const c = await caches.open(CACHE);
  await Promise.all(codeOf(html).map(async (u) => { if (await c.match(u, { ignoreVary: true })) return; const r = await fetch(u); if (!r.ok) throw new Error(`${u} ${r.status}`); await c.put(u, r); }));
  const headers = new Headers(res.headers); headers.delete('content-encoding'); headers.delete('content-length');
  await (await caches.open(PAGES)).put(path, new Response(html, { headers }));
  await setLive(build);
}
self.addEventListener('install', (e) => {
  const isPage = (u) => !u.includes('.');
  e.waitUntil((async () => {
    const pages = await caches.open(PAGES);
    await Promise.all([caches.open(CACHE).then((c) => c.addAll(SHELL.filter((u) => !isPage(u)))), pages.addAll(SHELL.filter(isPage).map((u) => new Request(u, { cache: 'no-store' })))]);
    // best effort and at most 20 s: a page whose code is not all here simply asks the network first, as before
    await Promise.race([Promise.allSettled(TABS.map(async (u) => { const r = await find(PAGES, u); if (r) await keepPage(u, r); })), new Promise((ok) => setTimeout(ok, 20000))]);
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => /^pearl-(shell|rsc|pages)-/.test(k) && ![CACHE, RSC, PAGES].includes(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request; const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (url.pathname.startsWith('/_next/static/') || /\.(png|svg|ico|webmanifest|woff2?|wasm)$/.test(url.pathname)) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      // only a good answer is saved (a "not found" used to be kept as if it were the file)
      if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {})); }
      else if (res.status === 404 && url.pathname.startsWith('/_next/static/')) e.waitUntil(setLive('?').catch(() => {}));   // code of an older version: next opening asks the network
      return res;
    })));
    return;
  }
  // The in-app move to another screen waits for that screen's file. On iPhone the connection to this site often hangs for a while
  // after the app is opened (Phone check 10-12-2026: screen + server "no answer", saved copies 3 ms), so taps did nothing.
  // Every screen is pre-built: its file is the same for every request of that page until the next version (checked: query string,
  // fetch-ahead and router headers give the same bytes). So answer from the saved copy at once and refresh it in the background.
  // Only a copy of the live version (owner 23-12-2026, PEARL-CVD-S "a is not iterable", also -N -P -Q -R): Next.js refuses an old screen file
  // only after reading it, and reading it already loads the old code. Turbopack keeps the first copy of each module, so the old machine tile
  // then ran inside the new app and called the wrong functions until a full reload. 'no-cache' = always ask if it changed (a small 304): the
  // files are sent with stale-while-revalidate=30 days, so the browser's own cache gave the old ones too, also for the fetch-ahead parts.
  if (req.headers.get('RSC') === '1' && req.headers.get('Next-Router-Segment-Prefetch')) { e.respondWith(fetch(req, { cache: 'no-cache' })); return; }
  if (req.headers.get('RSC') === '1') {
    const key = new Request(url.origin + url.pathname + '?rsc');
    e.respondWith(caches.open(RSC).then(async (c) => {
      const saved = await c.match(key); const build = saved && screenBuild(await saved.clone().text()); const hit = build && build === await liveBuild() ? saved : null;
      const fromNet = fetch(req, { cache: 'no-cache' }).then((res) => {
        if (res.ok && (res.headers.get('content-type') || '').includes('text/x-component')) { const copy = res.clone(); c.put(key, copy); }
        return res;
      });
      if (hit) { e.waitUntil(fromNet.catch(() => {})); return hit; }
      return Promise.race([fromNet, new Promise((res) => setTimeout(() => res(Response.error()), RSC_WAIT_MS))]);
    }));
    return;
  }
  if (req.mode === 'navigate') {
    // Every screen is pre-built and the same whatever its ?query, so the saved page of the live version opens at once and the network
    // answer only updates the saved copy for next time (a newer version then reloads the app: SwRegister). Otherwise the network goes
    // first: at most 2.5 s when the saved page is whole (weak Wi-Fi), longer when some of its code is missing, and the saved page after that.
    // 'no-store': pages are sent with stale-while-revalidate=30 days, so the browser's own cache could answer with an old version, and one
    // hung request there holds up the next ones for the same page.
    const fromNet = fetch(req, { cache: 'no-store' }).then(plain);
    const kept = fromNet.then((res) => (res.ok ? keepPage(url.pathname, res.clone()) : undefined)).catch(() => {});
    e.waitUntil(kept);
    e.respondWith((async () => {
      const saved = await savedPage(url.pathname).catch(() => null);
      if (saved && saved.current) return saved.res;
      const other = async () => (saved ? saved.res : (await find(PAGES, '/')) || Response.error());
      const late = new Promise((ok) => setTimeout(ok, saved && !saved.whole ? RSC_WAIT_MS : 2500));
      return Promise.race([fromNet.catch(other), late.then(other)]);
    })());
  }
});
