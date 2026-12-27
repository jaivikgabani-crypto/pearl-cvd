'use client';
// The bar above the phone keyboard (owner 23-12-2026; the live value 27-12-2026), on every entry form: which box of which machine / lot, what is typed
// in it now with its unit, and ← Done Next. Whatever the page does, the person always reads here what goes in. Not on search, scan, PIN and sign-in
// boxes (plainBox in focus.ts). Final heights fill the same bar with the cell (HeightEntry).
import { useEffect, useState } from 'react';
import { type BarInfo, barInfo, fieldBeside, focusNextField, focusPrevField, KB_BAR, typedNow } from '@/lib/focus';

export interface KbBarProps { field: string; context?: string; value: string; unit?: string; was?: string; first: boolean; last: boolean; prev: () => void; next: () => void; done: () => void; prevLabel?: string }
export function KbBar({ field, context, value, unit, was, first, last, prev, next, done, prevLabel = 'Previous box' }: KbBarProps) {
  // the box keeps the focus while the bar is tapped, or the keyboard would close
  return (
    <div data-kb-bar role="group" aria-label="Keyboard bar" className="fixed inset-x-0 z-[70] items-center gap-2 border-t border-slate-200 bg-white px-2 text-slate-900" style={{ bottom: 'var(--kb-inset, 0px)', height: KB_BAR }}
      onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}>
      <button type="button" aria-label={prevLabel} disabled={first} onClick={prev} className="h-11 w-11 shrink-0 rounded-xl text-lg font-semibold ring-1 ring-inset ring-slate-300 disabled:opacity-40">←</button>
      <div className="min-w-0 flex-1 text-center leading-tight">
        <p className="truncate text-xs text-slate-600"><b className="text-slate-900">{field}</b>{context ? ` · ${context}` : ''}</p>
        <p className="flex items-baseline justify-center gap-1 whitespace-nowrap tabular-nums"><b data-kb-value className="truncate text-xl">{value || '–'}</b>{unit && <span className="text-sm text-slate-600">{unit}</span>}{was && <span className="truncate text-xs text-slate-600">· {was}</span>}</p>
      </div>
      {!last && <button type="button" onClick={done} className="h-11 shrink-0 rounded-xl px-2.5 text-sm font-semibold ring-1 ring-inset ring-slate-300">Done</button>}
      <button type="button" onClick={next} className="h-11 shrink-0 rounded-xl bg-slate-900 px-3.5 text-sm font-semibold text-white">{last ? 'Done' : 'Next →'}</button>
    </div>);
}

export default function FocusBar() {
  const [b, setB] = useState<BarInfo | null>(null); const [value, setValue] = useState('');
  useEffect(() => {
    let raf = 0; const show = (el: Element) => setValue((v) => typedNow(el as HTMLInputElement, v));
    const onIn = (e: FocusEvent) => { const el = e.target as Element; const i = el.hasAttribute('data-kb-center') ? null : barInfo(el); setB(i); if (i) { setValue(''); show(el); } };
    const onType = (e: Event) => { const el = e.target as Element; cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { if (el === document.activeElement) show(el); }); };   // after the form has cleaned it
    const onOut = () => window.setTimeout(() => setB((x) => (x && document.activeElement !== x.el ? null : x)), 120);
    document.addEventListener('focusin', onIn); document.addEventListener('focusout', onOut); document.addEventListener('input', onType);
    return () => { cancelAnimationFrame(raf); document.removeEventListener('focusin', onIn); document.removeEventListener('focusout', onOut); document.removeEventListener('input', onType); };
  }, []);
  if (!b) return null;
  return <KbBar {...b} value={value} prev={() => focusPrevField(b.el)} next={() => (fieldBeside(b.el, 1) ? focusNextField(b.el) : b.el.blur())} done={() => b.el.blur()} />;
}
