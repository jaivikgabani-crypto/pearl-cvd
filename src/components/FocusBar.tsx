'use client';
// The slim bar above the phone keyboard (owner 23-12-2026), on every entry form: which machine / lot, which box, its last value, and ← Next / Done.
// Not on search, scan, PIN and sign-in boxes (plainBox in focus.ts). Final heights keep their own bar with the cell number (HeightEntry).
import { useEffect, useState } from 'react';
import { type BarInfo, barInfo, fieldBeside, focusNextField, focusPrevField, KB_BAR } from '@/lib/focus';

export default function FocusBar() {
  const [b, setB] = useState<BarInfo | null>(null);
  useEffect(() => {
    const onIn = (e: FocusEvent) => { const el = e.target as Element; setB(el.hasAttribute('data-kb-center') ? null : barInfo(el)); };
    const onOut = () => window.setTimeout(() => setB((x) => (x && document.activeElement !== x.el ? null : x)), 120);
    document.addEventListener('focusin', onIn); document.addEventListener('focusout', onOut);
    return () => { document.removeEventListener('focusin', onIn); document.removeEventListener('focusout', onOut); };
  }, []);
  if (!b) return null;
  // the box keeps the focus while the bar is tapped, or the keyboard would close
  return (
    <div data-kb-bar role="group" aria-label="Keyboard bar" className="fixed inset-x-0 z-[70] items-center gap-2 border-t border-slate-200 bg-white px-2 text-slate-900" style={{ bottom: 'var(--kb-inset, 0px)', height: KB_BAR }}
      onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}>
      <button type="button" aria-label="Previous box" disabled={b.first} onClick={() => focusPrevField(b.el)} className="h-11 w-11 shrink-0 rounded-xl text-lg font-semibold ring-1 ring-inset ring-slate-300 disabled:opacity-40">←</button>
      <div className="min-w-0 flex-1 text-center leading-tight">
        {b.context && <p className="truncate text-xs text-slate-600">{b.context}</p>}
        <p className="truncate text-sm tabular-nums"><b>{b.field}</b>{b.was && <span className="text-slate-600"> · {b.was}</span>}</p>
      </div>
      <button type="button" onClick={() => (fieldBeside(b.el, 1) ? focusNextField(b.el) : b.el.blur())} className="h-11 shrink-0 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white">{b.last ? 'Done' : 'Next →'}</button>
    </div>);
}
