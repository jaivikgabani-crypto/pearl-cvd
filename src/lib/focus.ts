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
  // on to a list or a date: the keyboard closes, so place() has nothing to do
  if (isOpen() && !typesText(el)) el.scrollIntoView({ block: 'center', behavior: motion() });
}
export function focusNextField(from: HTMLElement) { const next = fieldBeside(from, 1); if (next) go(next); else from.blur(); }

const typing = (el: Element | null): el is HTMLElement => !!el && (el.matches('textarea, select, [contenteditable="true"]')
  || (el.tagName === 'INPUT' && !SKIP.has((el as HTMLInputElement).type)));
const PICKERS = new Set(['date', 'time', 'datetime-local', 'month', 'week']);
/** a box that opens the letter / number keyboard (a list or a date opens its own picker) */
const typesText = (el: Element | null): el is HTMLInputElement | HTMLTextAreaElement => typing(el) && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !PICKERS.has((el as HTMLInputElement).type)));

// ── the focus area (owner 23-12-2026) ─────────────────────────────────────────────────────────────────────────────────────────────
// While the phone keyboard is up, every form shows the box being filled together with its label, and enough room to scroll the last box and Save above
// the keyboard. Nothing of ours floats there (owner 27-12-2026, PR 160): the phone's own keyboard has Next / Done, ∧ ∨ ✓, and Safari its address pill.
/** free room kept under the box being filled: Safari's floating address pill and its ∧ ∨ ✓ row lie over the lower edge of the visible part */
export const CLEAR = 96;
const GAP = 8;
/** … less on a phone on its side, where the box itself would not fit any more */
export const clearOf = (height: number) => Math.max(GAP, Math.min(CLEAR, height - 80));
type Span = { top: number; bottom: number };

/** a keyboard is at least this high; the address bar and the iPhone's own ∧ ∨ Done row are not one */
const KB_MIN = 80;
/** how much of the page the on-screen keyboard covers (px): the page keeps its height, only the visual viewport shrinks */
export const keyboardInset = (inner: number, vvHeight: number, vvTop: number) => { const px = Math.round(inner - vvHeight - vvTop); return px > KB_MIN ? px : 0; };
type View = { top: number; height: number };
/** how far to scroll so a block starts at the top of the strip (the holder map with its box) */
export const topDelta = (b: Span, view: View) => Math.round(b.top - view.top - GAP);
/** the block, or a part of it, is under the notch, in the room kept under it or behind the keyboard */
export const isHidden = (b: Span, view: View) => b.top < view.top || b.bottom > view.top + view.height - clearOf(view.height);
/** 0 when the block already sits inside the strip, else only as far as needed to bring it in (owner 29-12-2026: centring it made the page jump);
 *  one taller than the strip starts at its top */
export const placeDelta = (b: Span, view: View) => {
  const lo = view.top + GAP, hi = view.top + view.height - clearOf(view.height);
  if (b.top < lo) return Math.floor(b.top - lo);
  return b.bottom > hi ? Math.ceil(Math.min(b.bottom - hi, b.top - lo)) : 0;
};
const motion = (): ScrollBehavior => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

const px = (name: string) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0;
/** what is really visible: below the notch and below a line that stays on top of the page (data-kb-top, the work at the laser) */
function strip(el?: Element) {
  const vv = window.visualViewport; const bar = !el || el.closest('[role="dialog"]') ? null : document.querySelector<HTMLElement>('[data-kb-top]'); const notch = px('--sat') + (bar?.offsetHeight ?? 0);
  return { top: (vv?.offsetTop ?? 0) + notch, height: (vv?.height ?? innerHeight) - notch };
}
/** the box with its label and hint, or with what must be seen beside it (data-kb-block, the holder map); taller than the strip counts as the box alone */
function blockOf(el: HTMLElement, height: number): Span & { pin?: boolean } {
  const r = el.getBoundingClientRect(), room = height - clearOf(height) - GAP; let top = r.top, bottom = r.bottom;
  const all = el.closest('[data-kb-block]')?.getBoundingClientRect(); if (all && bottom - all.top <= room) return { top: all.top, bottom, pin: true };   // what stands under the box may lie in the clear room
  for (const l of (el as HTMLInputElement).labels ?? []) { const b = l.getBoundingClientRect(); top = Math.min(top, b.top); bottom = Math.max(bottom, b.bottom); }
  return bottom - top > room ? { top: r.top, bottom: r.bottom } : { top, bottom };
}
const isOpen = () => document.documentElement.hasAttribute('data-kb');

/** Put the box being filled in the free strip. A sheet scrolls inside itself, never the page behind it (16-12-2026: the batch grid jumped). */
export function showAboveKeyboard(el: Element | null) {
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
  if (main instanceof HTMLElement) {   // the free part of the sheet: under its title, above its pinned Save (which stands in the clear room)
    const r = main.getBoundingClientRect(), top = Math.max(view.top, r.top), end = view.top + view.height;
    view = { top, height: Math.min(end, r.bottom - GAP + clearOf(end - top)) - top };
  }
  let b: ReturnType<typeof blockOf> = blockOf(el, view.height);
  for (const l of lists) {   // a list inside the page: only until the box shows in it
    const r = l.getBoundingClientRect(); const by = b.bottom > r.bottom ? b.bottom - r.bottom + GAP : b.top < r.top ? b.top - r.top - GAP : 0;
    if (by) { const was = l.scrollTop; l.scrollTop += by; const d = l.scrollTop - was; b = { ...b, top: b.top - d, bottom: b.bottom - d }; }
  }
  const by = b.pin ? topDelta(b, view) : placeDelta(b, view);
  if (Math.abs(by) >= (b.pin ? 2 : 8) || (by && isHidden(b, view))) main.scrollBy({ top: by, behavior: motion() });
}

const words = (el: Element) => `${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('placeholder') ?? ''}`.trim();
/** search, scan, PIN and sign-in boxes: no "Next" on the keyboard */
export const plainBox = (el: Element) => /^(search|password|email)$/.test(el.getAttribute('type') ?? '') || el.id === 'pin-input' || el.hasAttribute('data-own-enter')
  || /^(search|scan|find|filter)\b/i.test(words(el));

/** a box for a number: the phone's 3 × 4 pad (not the PIN) */
const numberBox = (el: EventTarget | null): el is HTMLInputElement => el instanceof HTMLInputElement && !el.readOnly && el.id !== 'pin-input'
  && (el.type === 'number' || /^(decimal|numeric)$/.test(el.getAttribute('inputmode') ?? ''));
const selectAll = (el: HTMLInputElement) => { try { el.setSelectionRange(0, el.value.length); } catch { el.select(); } };

/** whole app: follow the phone keyboard. html[data-kb] = it is up; --kb-inset = what it covers now; --kb-h = its height (room at the page end);
 *  --vv-top / --vv-h = the visible part (sheets, the holder map). */
export function watchKeyboard() {
  const vv = window.visualViewport; const root = document.documentElement; let timer = 0, since = 0, raf = 0, away = false;   // away: the person scrolled since this box was opened
  let tapped: HTMLInputElement | null = null, was = '';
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
    return up && !was;
  };
  const place = () => { sync(); const a = document.activeElement; if (typing(a)) showAboveKeyboard(a); };
  const stop = () => clearTimeout(timer); const onTouch = () => { away = true; stop(); };
  // ONE scroll per box, after the last thing that changes the visible part (owner 29-12-2026: several in a row fought Safari's own and bounced)
  const soon = (ms: number) => { stop(); timer = window.setTimeout(place, ms); };
  const onIn = (e: FocusEvent) => {
    const t = e.target; if (!typing(t as Element)) return; since = Date.now(); away = false; sync();
    soon(isOpen() ? 60 : 350);   // the keyboard slides in for ¼ to ⅓ s; already up (the next box) = at once
    // the old number is selected, so typing replaces it (a second tap places the caret as usual); never once a key has changed it
    tapped = touch.matches && numberBox(t) && t.value && t.value !== '-' ? t : null;
    if (tapped) { const el = tapped, v = (was = el.value); window.setTimeout(() => { if (document.activeElement === el && el.value === v) selectAll(el); }, 0); }
  };
  const onClick = (e: Event) => { if (tapped && e.target === tapped && tapped.value === was) { e.preventDefault(); selectAll(tapped); } tapped = null; };   // the tap itself puts the caret down after focus
  // a button that works on the form (inside data-keep-kb) does not take the keyboard away, so nothing moves under the finger
  const onPress = (e: Event) => { const t = e.target as Element;
    if (isOpen() && typing(document.activeElement) && t.closest('[data-keep-kb]') && t.closest('button, summary, label:has(input[type="checkbox"])')) e.preventDefault(); };
  const onOut = () => window.setTimeout(sync, 120);   // the next box may take over; the keyboard then stays
  // the keyboard came up, grew (word suggestions, another layout) or turned with the phone; it never pulls back someone who scrolled away
  const onResize = () => { if (sync() || Date.now() - since < 900 || !away) soon(180); };
  // whoever types looks at the box again: back in sight when it is not
  const onType = (e: Event) => { const el = e.target as Element; if (!isOpen() || !typesText(el)) return; const v = strip(el); if (isHidden(el.getBoundingClientRect(), v)) { away = false; soon(0); } };
  const onPan = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(sync); };   // an iPhone slides the visible part over the page
  document.addEventListener('focusin', onIn); document.addEventListener('focusout', onOut); document.addEventListener('touchmove', onTouch, { passive: true }); document.addEventListener('input', onType);
  document.addEventListener('mousedown', onPress); document.addEventListener('mouseup', onClick);
  vv?.addEventListener('resize', onResize); vv?.addEventListener('scroll', onPan); window.addEventListener('resize', onResize);
  return () => { document.removeEventListener('focusin', onIn); document.removeEventListener('focusout', onOut); document.removeEventListener('touchmove', onTouch); document.removeEventListener('input', onType);
    document.removeEventListener('mousedown', onPress); document.removeEventListener('mouseup', onClick);
    vv?.removeEventListener('resize', onResize); vv?.removeEventListener('scroll', onPan); window.removeEventListener('resize', onResize); cancelAnimationFrame(raf); stop(); };
}
