'use client';
// Owner (03-12-2026): in any entry form, Enter moves to the next box — like the machine reading. After the last box the keyboard closes.
const SKIP = new Set(['hidden', 'checkbox', 'radio', 'range', 'file', 'submit', 'button', 'reset', 'color', 'image']);
export function focusNextField(from: HTMLElement) {
  const scope = from.closest('[role="dialog"], form, main') ?? document.body;
  const all = [...scope.querySelectorAll<HTMLElement>('input, select, textarea')].filter((el) => {
    const i = el as HTMLInputElement;
    if (i.disabled || i.readOnly || el.tabIndex < 0 || (el.tagName === 'INPUT' && SKIP.has(i.type))) return false;
    if (el.closest('[aria-hidden="true"]')) return false;
    return el === from || el.getClientRects().length > 0;   // visible
  });
  const next = all[all.indexOf(from) + 1];
  if (!next) { from.blur(); return; }
  next.focus();
  if (next instanceof HTMLInputElement && next.value) { try { next.select(); } catch { /* not selectable */ } }
  showAboveKeyboard(next);
}

/** Owner 14-12-2026: the box being filled (e.g. Plenum Set) must show above the phone keyboard, never behind it.
 *  The keyboard shrinks the *visual* viewport (iPhone keeps the page size), so place the box inside what is really visible,
 *  below the top bar and a little above the keyboard. */
const TOP_GAP = 84, BOTTOM_GAP = 24;
export function showAboveKeyboard(el: Element | null) {
  if (!(el instanceof HTMLElement) || !el.isConnected) return;
  // a box inside a sheet or dialog: scrolling the page would only move the page behind it (plan 16-12-2026: the batch grid jumped)
  // (owner 16-12-2026: also when the focused box is in one, e.g. the piece picker's height boxes, so the page never jumps behind it)
  const modal = '[role="dialog"], [data-modal="true"]';
  if (el.closest(modal) || document.activeElement?.closest(modal)) return;
  const vv = window.visualViewport; const top = vv?.offsetTop ?? 0; const h = vv?.height ?? innerHeight;
  const r = el.getBoundingClientRect();
  const lo = top + TOP_GAP, hi = top + h - BOTTOM_GAP;
  if (r.bottom > hi) scrollBy({ top: Math.min(r.bottom - hi, r.top - lo), behavior: 'smooth' });
  else if (r.top < lo) scrollBy({ top: r.top - lo, behavior: 'smooth' });
}
/** how much of the page the on-screen keyboard covers (px): the page keeps its height, only the visual viewport shrinks. Address-bar moves are not a keyboard */
export const keyboardInset = (inner: number, vvHeight: number, vvTop: number) => { const px = Math.round(inner - vvHeight - vvTop); return px > 80 ? px : 0; };
/** how far to scroll so a box sits in the middle of what is left between the top bar and the keyboard (its own slim bar included) */
export const centreDelta = (box: { top: number; bottom: number }, view: { top: number; height: number }) =>
  Math.round((box.top + box.bottom) / 2 - (view.top + TOP_GAP + (view.top + view.height - KB_BAR)) / 2);
/** the "Cell #12 · Start 0.37 mm" bar above the keyboard */
export const KB_BAR = 52;
/** 22-12-2026: a height box (data-kb-center) is kept in the MIDDLE of the visible part, also inside a sheet. Worked out by hand:
 *  scrollIntoView({block:'center'}) centres in the whole page, and on an iPhone the lower half of that is behind the keyboard. */
export function centreAboveKeyboard(el: HTMLElement | null) {
  const vv = window.visualViewport; if (!el?.isConnected || !vv || !keyboardInset(innerHeight, vv.height, vv.offsetTop)) return;
  const by = centreDelta(el.getBoundingClientRect(), { top: vv.offsetTop, height: vv.height }); if (Math.abs(by) < 8) return;
  let p = el.parentElement; while (p && p !== document.body && !/(auto|scroll)/.test(getComputedStyle(p).overflowY)) p = p.parentElement;
  (p && p !== document.body ? p : window).scrollBy({ top: by, behavior: 'smooth' });
}
const typing = (el: Element | null): el is HTMLElement => !!el && (el.matches('textarea, select, [contenteditable="true"]')
  || (el.tagName === 'INPUT' && !SKIP.has((el as HTMLInputElement).type)));
/** whole app: keep the focused box above the keyboard while it opens, and mark the page as typing (the bottom bar steps aside) */
export function watchKeyboard() {
  const vv = window.visualViewport; let t1 = 0, t2 = 0;
  const root = document.documentElement;
  // --kb-inset: the covered height, for sheets and forms that make room for it
  const inset = () => { const k = vv && typing(document.activeElement) ? keyboardInset(innerHeight, vv.height, vv.offsetTop) : 0;
    root.toggleAttribute('data-kb', k > 0); if (k) root.style.setProperty('--kb-inset', `${k}px`); else root.style.removeProperty('--kb-inset'); };
  const place = () => { inset(); const a = document.activeElement; if (!typing(a)) return; if (a.hasAttribute('data-kb-center')) centreAboveKeyboard(a); else showAboveKeyboard(a); };
  const onIn = (e: FocusEvent) => {
    if (!typing(e.target as Element)) return;
    document.documentElement.setAttribute('data-typing', '');
    clearTimeout(t1); clearTimeout(t2); t1 = window.setTimeout(place, 120); t2 = window.setTimeout(place, 450);   // keyboard animation
  };
  const onOut = () => setTimeout(() => { if (!typing(document.activeElement)) document.documentElement.removeAttribute('data-typing'); inset(); }, 60);
  document.addEventListener('focusin', onIn); document.addEventListener('focusout', onOut); vv?.addEventListener('resize', place);
  return () => { document.removeEventListener('focusin', onIn); document.removeEventListener('focusout', onOut); vv?.removeEventListener('resize', place); clearTimeout(t1); clearTimeout(t2); };
}
