'use client';
import { useEffect } from 'react';

// A phone keeps the app open in the background for days. After a deploy the old copy asks for screens that no longer
// exist, so taps light up and nothing opens (owner 09-12-2026). Here: when the app comes back to the front (and every
// few minutes) it asks the server which version is live; if it is newer, it reloads. Saved work is safe: the outbox is
// in IndexedDB. It never reloads while someone is typing, and at most once a minute (no reload loop on weak signal).
export const MINE = process.env.NEXT_PUBLIC_BUILD ?? '';
const KEY = 'pearl_reload_at';

function reloadOnce() {
  try { const at = Number(sessionStorage.getItem(KEY) || 0); if (Date.now() - at < 60_000) return false; sessionStorage.setItem(KEY, String(Date.now())); } catch { /* storage blocked: still reload */ }
  window.location.reload(); return true;
}
const typing = () => { const a = document.activeElement; return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT'); };

// How long each part of the phone takes to answer when a tapped screen did not open (shown on Sync as "Phone check").
export const STUCK_KEY = 'pearl_stuck';
const within = <T,>(p: Promise<T>, ms = 1500) => {
  const t0 = performance.now();
  return Promise.race([p.then(() => `${Math.round(performance.now() - t0)} ms`, (e: unknown) => `error ${String((e as Error)?.message ?? e).slice(0, 60)}`),
    new Promise<string>((ok) => setTimeout(() => ok(`no answer in ${ms / 1000} s`), ms))]);
};
const hung = (r: string) => r.startsWith('no answer');
async function probe(to: string | null, extra: Record<string, unknown> = {}) {
  const sw = navigator.serviceWorker;
  const [screen, server, saved, storage] = await Promise.all([
    to ? within(fetch(to, { headers: { RSC: '1' }, cache: 'no-store' })) : Promise.resolve('-'),   // the request the in-app move waits for
    within(fetch('/api/version', { cache: 'no-store' })),
    within<unknown>(typeof caches === 'undefined' ? Promise.resolve() : caches.match('/')),
    within(import('@/lib/db').then(({ kvGet }) => kvGet('boot'))),
  ]);
  const rec = { at: new Date().toISOString(), from: window.location.pathname, to: to ? new URL(to).pathname : '-', build: MINE.slice(0, 7), online: navigator.onLine,
    standalone: window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true,
    helper: sw ? (sw.controller ? sw.controller.state : 'not in control') : 'none', screen, server, saved, storage, ...extra, ua: navigator.userAgent.slice(0, 120) };
  // a dead tap is recorded only when something was really stuck (not a button that simply changes nothing)
  if (!to && ![screen, server, storage].some(hung) && parseInt(String(extra.blocked ?? '0')) < 1000) return rec;
  try { const all = JSON.parse(localStorage.getItem(STUCK_KEY) || '[]') as unknown[]; localStorage.setItem(STUCK_KEY, JSON.stringify([rec, ...all].slice(0, 5))); } catch { /* */ }
  void import('@sentry/nextjs').then((S) => S.captureMessage(to ? 'stuck screen change' : 'dead tap', { level: 'warning', extra: rec })).catch(() => {});
  return rec;
}
// the phone's storage (IndexedDB) answering? On phones it can stop answering after the app was in the background; every save and
// person switch waits on it, so a tap lights up and nothing happens. A reload opens a fresh connection; saved work is in it already.
const storageAnswers = (ms: number) => within(import('@/lib/db').then(({ kvGet }) => kvGet('boot')), ms).then((r) => !hung(r));
// The screens the service worker keeps (the same pages as SHELL in public/sw.js). Each request goes through the service worker,
// which saves the answer in RSC_CACHE. Three at a time, each given up after 15 s; one that failed is fetched on its first real tap.
const RSC_CACHE = 'pearl-rsc-v1';
export const SCREENS = ['/', '/machines', '/batch', '/batches', '/more', '/result', '/setup', '/admin', '/machine', '/sync', '/laser', '/utilities',
  '/help', '/scan', '/stock', '/piece', '/labels', '/purchase', '/hold', '/final', '/issue', '/polish', '/dashboard', '/maintenance', '/cylinders',
  '/challan', '/oldstock', '/boxes', '/transfers'];
async function warmScreens() {
  if (!navigator.serviceWorker?.controller || !navigator.onLine) return;   // no helper in control yet: nothing would save them
  const todo = SCREENS.filter((p) => p !== window.location.pathname);
  const next = async (): Promise<void> => {
    const p = todo.shift(); if (!p) return;
    try { await fetch(p, { headers: { RSC: '1' }, cache: 'no-store', signal: AbortSignal.timeout?.(15_000) }); } catch { /* weak signal */ }
    return next();
  };
  await Promise.all([next(), next(), next()]);
}
const switchOffHelper = () => navigator.serviceWorker?.getRegistrations().then((rs) => Promise.all(rs.map((r) => r.unregister()))).catch(() => {});

export default function SwRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    // a new version: drop the saved screen files of the old one (the service worker answers screen changes from them, see sw.js),
    // then fetch this version's files ahead. Without that, the first tap on each screen after every deploy waited on the network
    // again, the very wait the saved files are there to avoid (Sentry PEARL-CVD-2 "stuck screen change", /stock, 4 min after a deploy).
    let warmT: ReturnType<typeof setTimeout> | undefined;
    try {
      if (MINE && localStorage.getItem('pearl_build') !== MINE) {
        const cleared = typeof caches === 'undefined' ? Promise.resolve(false) : caches.delete(RSC_CACHE).catch(() => false);
        localStorage.setItem('pearl_build', MINE);
        warmT = setTimeout(() => { void cleared.then(warmScreens); }, 4000);   // after the opening screen has fetched its own data
      }
    } catch { /* */ }
    let stale = false;
    const check = async () => {
      if (!MINE || !navigator.onLine) return;
      try {
        const r = await fetch('/api/version', { cache: 'no-store' }); if (!r.ok) return;
        const { build } = await r.json() as { build?: string };
        if (build && build !== MINE) { stale = true; if (!typing()) reloadOnce(); }
      } catch { /* offline: keep working on this copy */ }
    };
    // old copy and a tap on a link: open the page fresh instead of the in-app move that would hang
    let slow: ReturnType<typeof setTimeout> | undefined; let watchFrom: string | null = null; let goTo = '';
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target || a.origin !== window.location.origin) return;
      if (stale) { e.preventDefault(); e.stopPropagation(); window.location.assign(a.href); return; }
      // weak signal: the in-app move waits for the screen from the server. If it has not opened in 3 s, open it as a page
      // (the service worker gives the saved copy after 2.5 s), instead of a tap that seems to do nothing (owner 10-12-2026).
      if (a.href.split('#')[0] === window.location.href.split('#')[0]) return;
      // the first stuck tap starts the watch; more taps only change where it goes (owner 10-12-2026 video: tapping again and again
      // kept restarting it, so it never fired)
      if (watchFrom && window.location.href !== watchFrom) { clearTimeout(slow); watchFrom = null; }   // the last move worked: watch this one afresh
      goTo = a.href; if (watchFrom) return;
      const from = watchFrom = window.location.href;
      const moved = () => { if (window.location.href !== from) { watchFrom = null; return true; } return false; };
      slow = setTimeout(() => {
        if (moved() || typing()) { watchFrom = null; return; }
        // what is stuck, for the Sync screen + Sentry (owner 10-12-2026: iPhone still stuck after the 3 s fallback); at most 1.5 s, then load
        void probe(goTo).finally(() => { if (!moved()) window.location.assign(goTo); });
        // still on the old screen 6.5 s later: the page load itself hangs. On iPhone this is the offline helper (service worker) stuck
        // after the app was in the background. Switch it off and reload; the app works online without it and registers it again next start.
        slow = setTimeout(() => {
          if (moved()) return;
          void switchOffHelper().finally(() => { try { sessionStorage.setItem(KEY, '0'); } catch { /* */ } window.location.assign(goTo); });
        }, 6500);
      }, 3000);
    };
    // a screen's code failed to load (left over from an older version): reload
    const onErr = (ev: ErrorEvent | PromiseRejectionEvent) => {
      const m = String(('reason' in ev ? (ev.reason?.message ?? ev.reason) : ev.message) ?? '');
      if (/ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i.test(m)) reloadOnce();
    };
    const onVis = () => {
      if (document.visibilityState !== 'visible') return;
      void check();
      // back from the background: storage that no longer answers freezes every tap (owner 10-12-2026) -> reload at once
      void storageAnswers(3000).then((ok) => { if (!ok && !typing()) { void probe(null, { why: 'storage dead after resume' }); reloadOnce(); } });
    };
    // a tapped button that changes nothing on the screen in 4 s: find out what is stuck (Phone check + Sentry). Recover only when a
    // check proves it: storage not answering -> reload; the site not answering through the offline helper -> switch it off and reload.
    // A tap that simply does nothing never reloads (typed values stay).
    let tapT: ReturnType<typeof setTimeout> | undefined;
    const onTap = (e: MouseEvent) => {
      const b = (e.target as Element | null)?.closest?.('button, [role="button"], input[type="submit"]') as HTMLButtonElement | null;
      if (!b || b.disabled || b.getAttribute('aria-disabled') === 'true' || tapT) return;
      const from = window.location.href; const t0 = performance.now(); let changed = false;
      const outsideHeader = (n: Node) => { const el = n instanceof Element ? n : n.parentElement; return !el?.closest('header'); };
      const mo = new MutationObserver((ms) => { if (ms.some((m) => outsideHeader(m.target))) changed = true; });
      mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
      tapT = setTimeout(() => {
        mo.disconnect(); tapT = undefined;
        if (changed || window.location.href !== from) return;
        const late = Math.round(performance.now() - t0 - 4000);   // > 0: the phone's main thread was blocked that long
        void probe(null, { why: 'dead tap', tap: (b.innerText || b.getAttribute('aria-label') || '').slice(0, 40), blocked: `${late} ms` }).then((r) => {
          if (typing()) return;
          if (hung(r.storage)) reloadOnce();
          else if (hung(r.server) && navigator.serviceWorker?.controller) void switchOffHelper().finally(() => reloadOnce());
        });
      }, 4000);
    };
    document.addEventListener('click', onClick, true); document.addEventListener('click', onTap, true);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onVis); window.addEventListener('online', onVis);
    window.addEventListener('error', onErr); window.addEventListener('unhandledrejection', onErr);
    const t = setInterval(check, 5 * 60_000); void check();
    return () => {
      document.removeEventListener('click', onClick, true); document.removeEventListener('click', onTap, true); clearTimeout(tapT); document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', onVis); window.removeEventListener('online', onVis);
      window.removeEventListener('error', onErr); window.removeEventListener('unhandledrejection', onErr); clearInterval(t); clearTimeout(slow); clearTimeout(warmT);
    };
  }, []);
  return null;
}
