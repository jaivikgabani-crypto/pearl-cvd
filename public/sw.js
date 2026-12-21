// Pearl CVD service worker: keeps the app shell available offline.
// Data entry offline is handled by IndexedDB + the outbox, not by this cache. Supabase calls are never cached here.
const CACHE = 'pearl-shell-v28';
// screen files (React Server Component payloads) for the in-app move between screens, one per page (owner 10-12-2026)
// v2 (21-12-2026): v1 was never dropped across versions; activate below removes every other pearl-shell-* / pearl-rsc-* cache
const RSC = 'pearl-rsc-v2';
// a screen file with no saved copy waits at most this long (iPhone Home Screen app: a hung connection kept the move to /setup waiting for
// ever, floor 21-12-2026). On the error Next.js opens the page in full instead, which has its own 2.5 s fallback below.
const RSC_WAIT_MS = 8000;
const SHELL = ['/', '/machines', '/batch', '/batches', '/more', '/result', '/setup', '/admin', '/machine', '/sync', '/laser', '/utilities', '/help', '/scan', '/stock', '/piece', '/labels', '/purchase', '/hold', '/final', '/issue', '/polish', '/dashboard', '/maintenance', '/cylinders', '/challan', '/oldstock', '/boxes', '/transfers', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/logo.svg', '/logo-white.svg', '/logo-mark.svg', '/logo-mark-print.svg', '/apple-touch-icon.png', '/zxing_reader.wasm'];
// iPhone Safari refuses a page the service worker answers with a response that was redirected ("Response served by service worker has
// redirections"): the Home Screen app then shows nothing. Such a response is copied into a plain one before it is given or saved.
const plain = (res) => (res && res.redirected ? res.blob().then((b) => new Response(b, { status: res.status, statusText: res.statusText, headers: res.headers })) : res);
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => /^pearl-(shell|rsc)-/.test(k) && k !== CACHE && k !== RSC).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request; const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (url.pathname.startsWith('/_next/static/') || /\.(png|svg|ico|webmanifest|woff2?|wasm)$/.test(url.pathname)) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return res; })));
    return;
  }
  // The in-app move to another screen waits for that screen's file. On iPhone the connection to this site often hangs for a while
  // after the app is opened (Phone check 10-12-2026: screen + server "no answer", saved copies 3 ms), so taps did nothing.
  // Every screen is pre-built: its file is the same for every request of that page until the next version (checked: query string,
  // fetch-ahead and router headers give the same bytes). So answer from the saved copy at once and refresh it in the background.
  // After a new version the old copy makes Next.js load the page in full, which also works.
  if (req.headers.get('RSC') === '1' && !req.headers.get('Next-Router-Segment-Prefetch')) {
    const key = new Request(url.origin + url.pathname + '?rsc');
    e.respondWith(caches.open(RSC).then(async (c) => {
      const hit = await c.match(key);
      const fromNet = fetch(req).then((res) => {
        if (res.ok && (res.headers.get('content-type') || '').includes('text/x-component')) { const copy = res.clone(); c.put(key, copy); }
        return res;
      });
      if (hit) { e.waitUntil(fromNet.catch(() => {})); return hit; }
      return Promise.race([fromNet, new Promise((res) => setTimeout(() => res(Response.error()), RSC_WAIT_MS))]);
    }));
    return;
  }
  if (req.mode === 'navigate') {
    // Weak Wi-Fi / mobile signal: wait at most 2.5 s for the network, then open the saved copy.
    // The network answer still updates the saved copy for next time.
    const fromNet = fetch(req).then(plain).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; });
    const saved = () => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match(url.pathname) || caches.match('/')).then(plain);
    e.respondWith(new Promise((resolve) => {
      let done = false; const give = (r) => { if (!done && r) { done = true; resolve(r); } };
      const t = setTimeout(() => saved().then(give), 2500);
      fromNet.then((r) => { clearTimeout(t); give(r); }).catch(() => { clearTimeout(t); saved().then((hit) => give(hit || Response.error())); });
    }));
    e.waitUntil(fromNet.catch(() => {}));
  }
});
