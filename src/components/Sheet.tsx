'use client';
// A bottom sheet with boxes to fill (owner 23-12-2026): it lives in the visible part of the screen, so the keyboard never covers it.
// Title on top, the form scrolls in the middle (focus.ts brings the box being filled into view), Save pinned at the bottom.
import type { ReactNode } from 'react';

export default function Sheet({ label, title, close, footer, children }: { label: string; title: string; close: () => void; footer: ReactNode; children: ReactNode }) {
  return (
    <div className="kb-sheet fixed inset-x-0 z-50 flex items-end justify-center bg-black/60 print:hidden sm:items-center" onClick={close}>
      <div role="dialog" aria-modal="true" aria-label={label} data-kb-context={title} onClick={(e) => e.stopPropagation()} className="flex max-h-[96%] w-full max-w-lg flex-col rounded-t-3xl bg-white text-slate-900 sm:rounded-3xl">
        <div className="flex shrink-0 items-center gap-2 p-4 pb-2"><h2 className="flex-1 text-lg font-bold">{title}</h2>
          <button type="button" onClick={close} className="press min-h-11 rounded-full px-4 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300">Close</button></div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-2">{children}</div>
        <div className="kb-foot shrink-0 space-y-2 border-t border-slate-200 p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">{footer}</div>
      </div>
    </div>);
}
