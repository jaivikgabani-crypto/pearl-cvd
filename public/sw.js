// Pearl CVD service worker: keeps the app shell available offline.
// Data entry offline is handled by IndexedDB + the outbox, not by this cache. Supabase calls are never cached here.
const CACHE = 'pearl-shell-v26';
const SHELL = ['/', '/machines', '/batch', '/batches', '/more', '/result', '/setup', '/admin', '/machine', '/sync', '/laser', '/utilities', '/help', '/scan', '/stock', '/piece', '/labels', '/purchase', '/hold', '/final', '/issue', '/polish', '/dashboard', '/maintenance', '/cylinders', '/challan', '/oldstock', '/boxes', '/transfers', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/logo.svg', '/logo-white.svg', '/logo-mark.svg', '/logo-mark-print.svg', '/apple-touch-icon.png', '/zxing_reader.wasm'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request; const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (url.pathname.startsWith('/_next/static/') || /\.(png|svg|ico|webmanifest|woff2?|wasm)$/.test(url.pathname)) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return res; })));
    return;
  }
  if (req.mode === 'navigate') {
    // Weak Wi-Fi / mobile signal: wait at most 2.5 s for the network, then open the saved copy.
    // The network answer still updates the saved copy for next time.
    const fromNet = fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; });
    const saved = () => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match(url.pathname) || caches.match('/'));
    e.respondWith(new Promise((resolve) => {
      let done = false; const give = (r) => { if (!done && r) { done = true; resolve(r); } };
      const t = setTimeout(() => saved().then(give), 2500);
      fromNet.then((r) => { clearTimeout(t); give(r); }).catch(() => { clearTimeout(t); saved().then((hit) => give(hit || Response.error())); });
    }));
    e.waitUntil(fromNet.catch(() => {}));
  }
});
