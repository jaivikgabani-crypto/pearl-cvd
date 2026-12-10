'use client';
import { useEffect } from 'react';

// A phone keeps the app open in the background for days. After a deploy the old copy asks for screens that no longer
// exist, so taps light up and nothing opens (owner 09-12-2026). Here: when the app comes back to the front (and every
// few minutes) it asks the server which version is live; if it is newer, it reloads. Saved work is safe: the outbox is
// in IndexedDB. It never reloads while someone is typing, and at most once a minute (no reload loop on weak signal).
const MINE = process.env.NEXT_PUBLIC_BUILD ?? '';
const KEY = 'pearl_reload_at';

function reloadOnce() {
  try { const at = Number(sessionStorage.getItem(KEY) || 0); if (Date.now() - at < 60_000) return false; sessionStorage.setItem(KEY, String(Date.now())); } catch { /* storage blocked: still reload */ }
  window.location.reload(); return true;
}
const typing = () => { const a = document.activeElement; return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT'); };

export default function SwRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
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
    let slow: ReturnType<typeof setTimeout> | undefined;
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target || a.origin !== window.location.origin) return;
      if (stale) { e.preventDefault(); e.stopPropagation(); window.location.assign(a.href); return; }
      // weak signal: the in-app move waits for the screen from the server. If it has not opened in 3 s, open it as a page
      // (the service worker gives the saved copy after 2.5 s), instead of a tap that seems to do nothing (owner 10-12-2026).
      const from = window.location.href; clearTimeout(slow);
      if (a.href.split('#')[0] === from.split('#')[0]) return;
      slow = setTimeout(() => { if (window.location.href === from && !typing()) window.location.assign(a.href); }, 3000);
    };
    // a screen's code failed to load (left over from an older version): reload
    const onErr = (ev: ErrorEvent | PromiseRejectionEvent) => {
      const m = String(('reason' in ev ? (ev.reason?.message ?? ev.reason) : ev.message) ?? '');
      if (/ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i.test(m)) reloadOnce();
    };
    const onVis = () => { if (document.visibilityState === 'visible') void check(); };
    document.addEventListener('click', onClick, true);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onVis); window.addEventListener('online', onVis);
    window.addEventListener('error', onErr); window.addEventListener('unhandledrejection', onErr);
    const t = setInterval(check, 5 * 60_000); void check();
    return () => {
      document.removeEventListener('click', onClick, true); document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', onVis); window.removeEventListener('online', onVis);
      window.removeEventListener('error', onErr); window.removeEventListener('unhandledrejection', onErr); clearInterval(t); clearTimeout(slow);
    };
  }, []);
  return null;
}
