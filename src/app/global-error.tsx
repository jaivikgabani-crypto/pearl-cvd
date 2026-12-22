'use client';
// Last-resort error screen for the App Router; reports the render error to Sentry (loaded only now, so normal pages stay light).
import { useEffect } from 'react';
import { openFreshNext } from '@/lib/freshPage';

// a screen's code from an older version failed to load (cached copy after a deploy): reload once, not in a loop.
// Same key and 60 s guard as SwRegister's reloadOnce, which only sees errors React did not catch.
const STALE = /ChunkLoadError|Loading chunk|Loading CSS chunk|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|module factory is not available/i;
function reloadOnce() {
  try { const at = Number(sessionStorage.getItem('pearl_reload_at') || 0); if (Date.now() - at < 60_000) return false; sessionStorage.setItem('pearl_reload_at', String(Date.now())); } catch { /* storage blocked: still reload */ }
  window.location.reload(); return true;
}

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const stale = STALE.test(`${error?.name ?? ''} ${error?.message ?? ''}`);
  useEffect(() => {
    void (async () => {
      if (stale) { await openFreshNext(); if (reloadOnce()) return; }
      void import('@sentry/nextjs').then((Sentry) => Sentry.captureException(error));
    })();
  }, [error, stale]);
  // shown so a crash can be read off a phone without DevTools (owner 21-12-2026)
  const detail = error?.message || (error?.digest ? `digest ${error.digest}` : '');
  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center text-slate-900">
        <h1 className="text-2xl font-bold">Something went wrong</h1>
        <p className="text-slate-600">{stale ? 'A newer version of the app is out. Reloading…' : 'Your saved entries are safe on this phone. Try again.'}</p>
        <button onClick={() => (stale ? void openFreshNext().then(() => window.location.reload()) : reset())} className="h-12 rounded-xl bg-slate-900 px-6 font-semibold text-white">Try again</button>
        {detail && <p data-error-detail className="max-w-md break-words font-mono text-xs text-slate-500">{detail}</p>}
      </body>
    </html>
  );
}
