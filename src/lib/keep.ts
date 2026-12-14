'use client';
import { type Dispatch, type SetStateAction, useEffect, useState } from 'react';

/** Lists come back as they were left (owner 14-12-2026: "seeing a chocolate and closing it went to the seed list; it should go back to the
 *  chocolate list I was seeing, at the one I tapped. Everywhere"). Kept for this browser tab only (sessionStorage), so a fresh start is clean. */
const K = 'pearl-keep:';
function read<T>(key: string, init: T): T {
  if (typeof window === 'undefined') return init;
  try { const s = sessionStorage.getItem(K + key); return s == null ? init : (JSON.parse(s) as T); } catch { return init; }
}
/** useState that survives leaving the page and coming back (tab, search, filters, page of a list). */
export function useKept<T>(key: string, init: T): [T, Dispatch<SetStateAction<T>>] {
  const [v, setV] = useState<T>(() => read(key, init));
  useEffect(() => { try { sessionStorage.setItem(K + key, JSON.stringify(v)); } catch { /* storage blocked */ } }, [key, v]);
  return [v, setV];
}
/** Kept value read once, outside React state (e.g. to pick a starting tab when the address says nothing). */
export function kept<T>(key: string, init: T): T { return read(key, init); }
export function keep(key: string, v: unknown) { try { sessionStorage.setItem(K + key, JSON.stringify(v)); } catch { /* storage blocked */ } }

const here = () => location.pathname + location.search;
/** Whole app: remember how far down a screen was when a link on it was tapped; on Back (or the ← button) go to the same place once the
 *  list has drawn again. Opening a screen fresh still starts at the top. */
export function useScrollKeep(path: string) {
  useEffect(() => {
    const save = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.origin !== location.origin) return;
      try { sessionStorage.setItem(`${K}scroll:${here()}`, String(Math.round(scrollY))); } catch { /* storage blocked */ }
    };
    const pop = () => { try { sessionStorage.setItem(`${K}popped`, '1'); } catch { /* storage blocked */ } };
    document.addEventListener('click', save, true); window.addEventListener('popstate', pop);
    return () => { document.removeEventListener('click', save, true); window.removeEventListener('popstate', pop); };
  }, []);
  useEffect(() => {
    let y = 0;
    try {
      if (sessionStorage.getItem(`${K}popped`) !== '1') return;
      sessionStorage.removeItem(`${K}popped`); y = Number(sessionStorage.getItem(`${K}scroll:${here()}`) || 0);
    } catch { return; }
    if (!y) return;
    // the list may still be loading: wait (up to 4 s) until the page is tall enough, then go there; a touch or scroll by the person stops it
    let stop = false; const quit = () => { stop = true; };
    window.addEventListener('touchstart', quit, { once: true, passive: true }); window.addEventListener('wheel', quit, { once: true, passive: true });
    const t0 = Date.now();
    const tick = () => {
      if (stop) return;
      if (document.documentElement.scrollHeight - innerHeight >= y - 4) { scrollTo(0, y); return; }
      if (Date.now() - t0 < 4000) setTimeout(tick, 60); else scrollTo(0, y);
    };
    tick();
    return () => { stop = true; window.removeEventListener('touchstart', quit); window.removeEventListener('wheel', quit); };
  }, [path]);
}
