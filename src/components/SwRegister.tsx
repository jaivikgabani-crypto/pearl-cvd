'use client';
import { useEffect } from 'react';
import { openFreshNext } from '../lib/freshPage';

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
  void import('@/lib/sentryClient').then((S) => S.captureMessage(to ? 'stuck screen change' : 'dead tap', { level: 'warning', extra: rec })).catch(() => {});
  return rec;
}
// the phone's storage (IndexedDB) answering? On phones it can stop answering after the app was in the background; every save and
// person switch waits on it, so a tap lights up and nothing happens. A reload opens a fresh connection; saved work is in it already.
const storageAnswers = (ms: number) => within(import('@/lib/db').then(({ kvGet }) => kvGet('boot')), ms).then((r) => !hung(r));
/** dead only when a second, fresh question gets no answer either: right after waking from sleep the first can be slow (PEARL-CVD-4, 23-12-2026) */
export const storageDead = async (ask: (ms: number) => Promise<boolean> = storageAnswers) => !(await ask(3000)) && !(await ask(1500));
// A tap is dead when nothing changed and no screen opened. A tap that opened the print dialog is not: the dialog holds the
// page (2–41 s) and nothing changes behind it (Sentry PEARL-CVD-3/4: every Print on labels, boxes, challan was reported).
// Nor is a tap that took the page away (📷 opens the camera / file picker: page hidden or blurred; PEARL-CVD-4, 15-12-2026).
export const tapWasDead = (t: { changed: boolean; moved: boolean; printedAt: number; leftAt?: number; busy?: boolean; t0: number }) => !t.busy && !t.changed && !t.moved && t.printedAt < t.t0 && (t.leftAt ?? 0) < t.t0;
/** What a tap changed on the screen, watched from <html> (not <body>): the ☀/☾ toggle changes only <html data-theme> (PEARL-CVD-4,
 *  21-12-2026: every theme tap was reported dead). Changes inside the header (the tapped button's own icon) don't count. */
export function watchTap(doc: Document) {
  let changed = false;
  const outsideHeader = (n: Node) => { const el = n.nodeType === 1 ? n as Element : n.parentElement; return !el?.closest('header'); };
  const mo = new MutationObserver((ms) => { if (ms.some((m) => outsideHeader(m.target))) changed = true; });
  mo.observe(doc.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  return { changed: () => changed, stop: () => mo.disconnect() };
}
/** a screen's code is from an older version (Turbopack: "module factory is not available", PEARL-CVD-G 19-12-2026) */
export const staleCode = (m: string) => /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed|module factory is not available/i.test(m);
const switchOffHelper = () => navigator.serviceWorker?.getRegistrations().then((rs) => Promise.all(rs.map((r) => r.unregister()))).catch(() => {});

export default function SwRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    // a new version: drop the saved screen files of the old one (the service worker answers screen changes from them, see sw.js)
    try { if (MINE && localStorage.getItem('pearl_build') !== MINE) { void caches?.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('pearl-rsc-')).map((k) => caches.delete(k)))).catch(() => {}); localStorage.setItem('pearl_build', MINE); } } catch { /* */ }
    let stale = false;
    const check = async () => {
      if (!MINE || !navigator.onLine) return;
      try {
        const r = await fetch('/api/version', { cache: 'no-store' }); if (!r.ok) return;
        const { build } = await r.json() as { build?: string };
        if (build && build !== MINE) { stale = true; await openFreshNext(build); if (!typing()) reloadOnce(); }
      } catch { /* offline: keep working on this copy */ }
    };
    // old copy and a tap on a link: open the page fresh instead of the in-app move that would hang.
    // No timer that opens a tapped screen by itself later (owner 12-12-2026: removed; it reopened screens after Back).
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target || a.origin !== window.location.origin) return;
      if (stale) { e.preventDefault(); e.stopPropagation(); window.location.assign(a.href); return; }
    };
    // a screen's code failed to load (left over from an older version): reload
    const onErr = (ev: ErrorEvent | PromiseRejectionEvent) => {
      const m = String(('reason' in ev ? (ev.reason?.message ?? ev.reason) : ev.message) ?? '');
      if (staleCode(m)) void openFreshNext().then(reloadOnce);
    };
    const onVis = () => {
      if (document.visibilityState !== 'visible') return;
      void check();
      // back from the background: storage that no longer answers freezes every tap (owner 10-12-2026) -> reload at once
      void storageDead().then((dead) => { if (dead && !typing()) { void probe(null, { why: 'storage dead after resume' }); reloadOnce(); } });
    };
    // a tapped button that changes nothing on the screen in 4 s: find out what is stuck (Phone check + Sentry). Recover only when a
    // check proves it: storage not answering -> reload; the site not answering through the offline helper -> switch it off and reload.
    // A tap that simply does nothing never reloads (typed values stay).
    let tapT: ReturnType<typeof setTimeout> | undefined;
    let printedAt = 0; const onPrint = () => { printedAt = performance.now(); };
    let leftAt = 0; const onLeave = () => { if (document.visibilityState === 'hidden' || !document.hasFocus()) leftAt = performance.now(); };
    const onTap = (e: MouseEvent) => {
      const b = (e.target as Element | null)?.closest?.('button, [role="button"], input[type="submit"]') as HTMLButtonElement | null;
      if (!b || b.disabled || b.getAttribute('aria-disabled') === 'true' || tapT) return;
      const from = window.location.href; const t0 = performance.now(); const w = watchTap(document);
      tapT = setTimeout(() => {
        w.stop(); tapT = undefined;
        if (!tapWasDead({ changed: w.changed(), moved: window.location.href !== from, printedAt, leftAt, busy: !!b.querySelector('[aria-busy="true"]'), t0 })) return;
        const late = Math.round(performance.now() - t0 - 4000);   // > 0: the phone's main thread was blocked that long
        void probe(null, { why: 'dead tap', tap: (b.innerText || b.getAttribute('aria-label') || '').slice(0, 40), blocked: `${late} ms` }).then((r) => {
          if (typing()) return;
          if (hung(r.storage)) reloadOnce();
          else if (hung(r.server) && navigator.serviceWorker?.controller) void switchOffHelper().finally(() => reloadOnce());
        });
      }, 4000);
    };
    document.addEventListener('click', onClick, true); document.addEventListener('click', onTap, true); window.addEventListener('beforeprint', onPrint);
    window.addEventListener('blur', onLeave); document.addEventListener('visibilitychange', onLeave);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onVis); window.addEventListener('online', onVis);
    window.addEventListener('error', onErr); window.addEventListener('unhandledrejection', onErr);
    // owner 15-12-2026: a new version shows within a minute (was 5). Only while the app is on screen; no database call
    const t = setInterval(() => { if (!document.hidden) void check(); }, 60_000); void check();
    return () => {
      document.removeEventListener('click', onClick, true); document.removeEventListener('click', onTap, true); window.removeEventListener('beforeprint', onPrint); window.removeEventListener('blur', onLeave); document.removeEventListener('visibilitychange', onLeave); clearTimeout(tapT); document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', onVis); window.removeEventListener('online', onVis);
      window.removeEventListener('error', onErr); window.removeEventListener('unhandledrejection', onErr); clearInterval(t);
    };
  }, []);
  return null;
}
