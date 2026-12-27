'use client';
// Owner (03-12-2026): in any entry form, Enter moves to the next box — like the machine reading. After the last box the keyboard closes.
const SKIP = new Set(['hidden', 'checkbox', 'radio', 'range', 'file', 'submit', 'button', 'reset', 'color', 'image']);
const scopeOf = (from: HTMLElement) => from.closest('[role="dialog"], form, main') ?? document.body;
/** the boxes of the form around `from` that can be filled now, in page order */
function fieldsAround(from: HTMLElement) {
  return [...scopeOf(from).querySelectorAll<HTMLElement>('input, select, textarea')].filter((el) => {
    const i = el as HTMLInputElement;
    if (i.disabled || i.readOnly || el.tabIndex < 0 || (el.tagName === 'INPUT' && SKIP.has(i.type))) return false;
    if (el.closest('[aria-hidden="true"], details:not([open])')) return false;   // a folded section cannot take the focus
    return el === from || el.getClientRects().length > 0;   // visible
  });
}
/** a height table is filled down its column (data-col inside data-cols, owner 27-12-2026): then the next column, then what comes after the table */
export const fieldBeside = (from: HTMLElement, step: 1 | -1): HTMLElement | undefined => {
  const all = fieldsAround(from); const col = from.dataset.col, table = col && from.closest('[data-cols]'); if (!table) return all[all.indexOf(from) + step];
  const inside = all.filter((x) => table.contains(x)), cols = [...new Set(inside.map((x) => x.dataset.col))], order = cols.flatMap((c) => inside.filter((x) => x.dataset.col === c));
  return order[order.indexOf(from) + step] ?? all[all.indexOf(inside[step > 0 ? inside.length - 1 : 0]) + step];
};
function go(el: HTMLElement) {
  el.focus({ preventScroll: isOpen() && typesText(el) });   // on a PC the browser scrolls as always
  if (el instanceof HTMLInputElement && el.value) { try { el.select(); } catch { /* not selectable */ } }
  // from the bar to a list or a date: the keyboard closes, so place() has nothing to do
  if (isOpen() && !typesText(el)) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
}
export function focusNextField(from: HTMLElement) { const next = fieldBeside(from, 1); if (next) go(next); else from.blur(); }
export function focusPrevField(from: HTMLElement) { const prev = fieldBeside(from, -1); if (prev) go(prev); }

const typing = (el: Element | null): el is HTMLElement => !!el && (el.matches('textarea, select, [contenteditable="true"]')
  || (el.tagName === 'INPUT' && !SKIP.has((el as HTMLInputElement).type)));
const PICKERS = new Set(['date', 'time', 'datetime-local', 'month', 'week']);
/** a box that opens the letter / number keyboard (a list or a date opens its own picker) */
const typesText = (el: Element | null): el is HTMLInputElement | HTMLTextAreaElement => typing(el) && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !PICKERS.has((el as HTMLInputElement).type)));

// ── the focus area (owner 23-12-2026) ─────────────────────────────────────────────────────────────────────────────────────────────
// While the phone keyboard is up, every form shows: the bar (field, machine / lot, what is typed now with its unit, ← Done Next, 27-12-2026), the box being
// filled together with its label and hint, and enough room to scroll the last box and Save above the keyboard.
/** the bar above the keyboard */
export const KB_BAR = 60;
const GAP = 8, NEXT_ROOM = 64;   // NEXT_ROOM: what comes after the box (hint, next box, Save) still peeks out
type Span = { top: number; bottom: number };

/** a keyboard is at least this high; the address bar and the iPhone's own ∧ ∨ Done row are not one */
const KB_MIN = 80;
/** how much of the page the on-screen keyboard covers (px): the page keeps its height, only the visual viewport shrinks */
export const keyboardInset = (inner: number, vvHeight: number, vvTop: number) => { const px = Math.round(inner - vvHeight - vvTop); return px > KB_MIN ? px : 0; };
/** how far to scroll so a block sits in the middle of the free strip; one taller than the strip starts at its top */
export const centreDelta = (b: Span, view: { top: number; height: number }) => {
  const lo = view.top + GAP, hi = view.top + view.height - KB_BAR;
  return Math.round(Math.min((b.top + b.bottom) / 2 - (lo + hi) / 2, b.top - lo));
};
/** 0 when the block already sits well inside the strip (the page does not move at every tap), else centred */
export const placeDelta = (b: Span, view: { top: number; height: number }) =>
  (b.top >= view.top + GAP && b.bottom <= view.top + view.height - KB_BAR - NEXT_ROOM ? 0 : centreDelta(b, view));

/** the block, or a part of it, is under the notch, the bar or the keyboard */
export const isHidden = (b: Span, view: { top: number; height: number }) => b.top < view.top || b.bottom > view.top + view.height - KB_BAR;

const px = (name: string) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0;
/** what is really visible: below the notch and below a line that stays on top of the page (data-kb-top, the work at the laser) */
function strip(el?: Element) {
  const vv = window.visualViewport; const bar = !el || el.closest('[role="dialog"]') ? null : document.querySelector<HTMLElement>('[data-kb-top]'); const notch = px('--sat') + (bar?.offsetHeight ?? 0);
  return { top: (vv?.offsetTop ?? 0) + notch, height: (vv?.height ?? innerHeight) - notch };
}
/** the box with its label and hint, or with what must be seen beside it (data-kb-block, the holder map); taller than the strip counts as the box alone */
function blockOf(el: HTMLElement, height: number): Span {
  const all = el.closest('[data-kb-block]')?.getBoundingClientRect(); if (all && all.height <= height - KB_BAR - GAP) return { top: all.top, bottom: all.bottom };
  const r = el.getBoundingClientRect(); let top = r.top, bottom = r.bottom;
  for (const l of (el as HTMLInputElement).labels ?? []) { const b = l.getBoundingClientRect(); top = Math.min(top, b.top); bottom = Math.max(bottom, b.bottom); }
  return bottom - top > height - KB_BAR - GAP ? { top: r.top, bottom: r.bottom } : { top, bottom };
}
const isOpen = () => document.documentElement.hasAttribute('data-kb');

/** Put the box being filled in the free strip. A sheet scrolls inside itself, never the page behind it (16-12-2026: the batch grid jumped). */
export function showAboveKeyboard(el: Element | null, always = false) {
  if (!(el instanceof HTMLElement) || !el.isConnected || !isOpen()) return;
  const lists: HTMLElement[] = []; let sheet = false;
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const s = getComputedStyle(p);
    if (/(auto|scroll)/.test(s.overflowY) && p.scrollHeight > p.clientHeight + 1) lists.push(p);
    if (s.position === 'fixed') { sheet = true; break; }
    if (s.position === 'sticky') return;   // a search row that stays on top anyway
  }
  const main = sheet ? lists.pop() : window; if (!main) return;
  let view = strip(el);
  if (main instanceof HTMLElement) {   // the free part of the sheet: under its title, above its pinned Save
    const r = main.getBoundingClientRect(); const top = Math.max(view.top, r.top);
    view = { top, height: Math.min(view.top + view.height, r.bottom + KB_BAR) - top };
  }
  let b = blockOf(el, view.height);
  for (const l of lists) {   // a list inside the page: only until the box shows in it
    const r = l.getBoundingClientRect(); const by = b.bottom > r.bottom ? b.bottom - r.bottom + GAP : b.top < r.top ? b.top - r.top - GAP : 0;
    if (by) { const was = l.scrollTop; l.scrollTop += by; const d = l.scrollTop - was; b = { top: b.top - d, bottom: b.bottom - d }; }
  }
  const by = always ? centreDelta(b, view) : placeDelta(b, view);
  if (Math.abs(by) >= 8) main.scrollBy({ top: by, behavior: 'smooth' });
}
/** 22-12-2026: a height box (data-kb-center) is kept in the MIDDLE of the visible part, also inside a sheet */
export const centreAboveKeyboard = (el: HTMLElement | null) => showAboveKeyboard(el, true);

const words = (el: Element) => `${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('placeholder') ?? ''}`.trim();
/** search, scan, PIN and sign-in boxes: no bar, no "Next" */
export const plainBox = (el: Element) => /^(search|password|email)$/.test(el.getAttribute('type') ?? '') || el.id === 'pin-input' || el.hasAttribute('data-own-enter')
  || /^(search|scan|find|filter)\b/i.test(words(el)) || !!el.closest('[data-kb-nobar]');
export type BarInfo = { el: HTMLElement; context: string; field: string; unit: string; /** the reading before, or what it held when it was opened */ was: string; first: boolean; last: boolean };
const tidy = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ').trim();
/** the words of the label that stand before the box ("Weight", not its unit or hint) */
function labelText(el: HTMLElement) {
  const l = (el as HTMLInputElement).labels?.[0]; if (!l) return '';
  if (!l.contains(el)) return tidy(l.textContent);
  const w = document.createTreeWalker(l, NodeFilter.SHOW_TEXT); let t = '';
  for (let n = w.nextNode(); n && !(el.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING); n = w.nextNode()) t += ` ${n.textContent}`;
  return tidy(t);
}
/** What the bar says for this box, or null when it gets none. A form names itself with data-kb-context, else the sheet's or page's title;
 *  the last value is data-kb-last (a reading), else what a number box held when it was opened. */
export function barInfo(el: Element | null): BarInfo | null {
  if (!typesText(el) || plainBox(el) || !el.closest('main, [role="dialog"]')) return null;
  const sheet = el.closest('[role="dialog"]');
  const context = tidy(el.closest<HTMLElement>('[data-kb-context]')?.dataset.kbContext || sheet?.getAttribute('aria-label') || document.querySelector('main h1')?.textContent);
  const number = el.getAttribute('type') === 'number' || /^(decimal|numeric)$/.test(el.getAttribute('inputmode') ?? '');
  const last = el.dataset.kbLast; const unit = el.dataset.kbUnit ?? '';
  const was = last ? `last ${last}` : number && el.value ? `was ${el.value}` : '';
  // "Piece 1 post-facing height (µm)" → "Piece 1 post-facing": the unit stands beside the value
  return { el, context, field: tidy(el.getAttribute('aria-label')).replace(/( height)?( for all)? \(µm\)$/, '$2').replace(/ \((mm|ct)\)$/, '') || labelText(el) || tidy(el.getAttribute('placeholder')), unit, was, first: !fieldBeside(el, -1), last: !fieldBeside(el, 1) };
}

/** what stands in the box now. A number that is not finished yet ("4.") reads as empty on an iPhone: what was shown stays. Of a long text the end */
export function typedNow(el: { value: string; validity?: { badInput: boolean } }, before = ''): string {
  if (el.validity?.badInput) return before; const t = tidy(el.value); return t.length > 26 ? `…${t.slice(-25)}` : t;
}

/** whole app: follow the phone keyboard. html[data-kb] = it is up; --kb-inset = what it covers now (the bar sits on it); --kb-h = its height
 *  (room at the page end); --vv-top / --vv-h = the visible part (sheets); --kb-bar = the bar's height when this box has one. */
export function watchKeyboard() {
  const vv = window.visualViewport; const root = document.documentElement; const timers = new Set<number>(); let since = 0, raf = 0, away = false;   // away: the person scrolled since this box was opened
  const touch = matchMedia('(pointer: coarse)');
  // the tallest window at this width: a browser that shrinks the whole page for the keyboard is noticed too
  let full = { w: innerWidth, h: innerHeight };
  const sync = () => {
    if (full.w !== innerWidth) full = { w: innerWidth, h: innerHeight }; else full.h = Math.max(full.h, innerHeight);
    const a = document.activeElement; const h = vv ? vv.height * vv.scale : innerHeight; const kb = Math.round(full.h - h);
    const up = touch.matches && typing(a) && kb > KB_MIN; const was = isOpen();
    root.toggleAttribute('data-kb', up);
    const top = vv?.offsetTop ?? 0;
    const set = (k: string, v: number) => (up ? root.style.setProperty(k, `${Math.round(v)}px`) : root.style.removeProperty(k));
    set('--kb-inset', Math.max(0, innerHeight - (vv?.height ?? innerHeight) - top)); set('--kb-h', kb); set('--vv-top', top); set('--vv-h', vv?.height ?? innerHeight);
    set('--kb-bar', up && (a!.hasAttribute('data-kb-center') || barInfo(a)) ? KB_BAR : 0);
    return up && !was;
  };
  const place = () => { sync(); const a = document.activeElement; if (typing(a)) showAboveKeyboard(a, a.hasAttribute('data-kb-center')); };
  const stop = () => { timers.forEach(clearTimeout); timers.clear(); }; const onTouch = () => { away = true; stop(); };
  const soon = (...ms: number[]) => { stop(); ms.forEach((t) => timers.add(window.setTimeout(place, t))); };
  const onIn = (e: FocusEvent) => { if (!typing(e.target as Element)) return; since = Date.now(); away = false; sync(); soon(30, 180, 450); };   // the keyboard slides in for ~¼ s
  const onOut = () => window.setTimeout(sync, 120);   // the next box may take over; the keyboard then stays
  // the keyboard came up, grew (word suggestions, another layout) or turned with the phone; it never pulls back someone who scrolled away
  const onResize = () => { if (sync() || Date.now() - since < 900 || !away) soon(20, 250); };
  // whoever types looks at the box again: back in sight when it is not
  const onType = (e: Event) => { const el = e.target as Element; if (!isOpen() || !typesText(el)) return; const v = strip(el); if (isHidden(el.getBoundingClientRect(), v)) { away = false; soon(0); } };
  const onPan = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(sync); };   // an iPhone slides the visible part over the page
  document.addEventListener('focusin', onIn); document.addEventListener('focusout', onOut); document.addEventListener('touchmove', onTouch, { passive: true }); document.addEventListener('input', onType);
  vv?.addEventListener('resize', onResize); vv?.addEventListener('scroll', onPan); window.addEventListener('resize', onResize);
  return () => { document.removeEventListener('focusin', onIn); document.removeEventListener('focusout', onOut); document.removeEventListener('touchmove', onTouch); document.removeEventListener('input', onType);
    vv?.removeEventListener('resize', onResize); vv?.removeEventListener('scroll', onPan); window.removeEventListener('resize', onResize); cancelAnimationFrame(raf); stop(); };
}
