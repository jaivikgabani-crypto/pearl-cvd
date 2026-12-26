'use client';
// Browser tab title = the screen's own title (redesign plan 16-12-2026: every tab said "Pearl CVD").
// Taken from the page itself, so no screen has to set it: an element with data-tab-title wins, else the first <main> h1, where a
// batch name (machine · run, shown with styled parts) is read from its aria-label. Home is "Today".
import { useEffect } from 'react';

export function titleFrom(root: ParentNode, path: string): string | null {
  if (path === '/') return 'Today';
  const set = root.querySelector('[data-tab-title]')?.getAttribute('data-tab-title');
  if (set) return set;
  const h = root.querySelector('main h1'); if (!h) return null;
  const c = h.cloneNode(true) as Element;
  c.querySelectorAll('[aria-label^="Batch "]').forEach((e) => e.replaceWith(` ${e.getAttribute('aria-label')!.slice(6)} `));
  return c.textContent?.replace(/\s+/g, ' ').trim() || null;
}

// the sandbox copy says so in the tab too (docs/sandbox.md)
const APP = process.env.NEXT_PUBLIC_SANDBOX === '1' ? 'SANDBOX · Pearl CVD' : 'Pearl CVD';

export function usePageTitle(path: string) {
  useEffect(() => {
    let raf = 0;
    const apply = () => { raf = 0; const t = titleFrom(document, path); const want = !t ? APP : t === 'Pearl CVD' && APP !== t ? APP : `${t} · ${APP}`; if (document.title !== want) document.title = want; };
    const mo = new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(apply); });
    apply(); mo.observe(document.body, { subtree: true, childList: true, characterData: true });
    return () => { mo.disconnect(); if (raf) cancelAnimationFrame(raf); };
  }, [path]);
}
