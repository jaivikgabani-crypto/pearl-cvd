// The service worker opens a saved page first (public/sw.js). When that page may be old, say which version is live ('?' = unknown), so the
// next opening asks the network first; the saved page stays as the way in without internet. Same names as in sw.js (tests/sw.test.ts).
export const PAGES_CACHE = 'pearl-pages-v1', LIVE_KEY = '/__pearl-live';
export async function openFreshNext(build = '?'): Promise<void> {
  if (typeof caches === 'undefined') return;
  // at most half a second: phone storage that hangs must not hold back the reload
  await Promise.race([caches.open(PAGES_CACHE).then((c) => c.put(LIVE_KEY, new Response(build))).catch(() => {}), new Promise((ok) => setTimeout(ok, 500))]);
}
