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
  next.scrollIntoView({ block: 'center', behavior: 'smooth' });
}
