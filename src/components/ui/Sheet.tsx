'use client';
// The one sheet / dialog of the app (Pearl UI v1, docs/design-system.md), layer L3. It lives in the visible part of the screen, so the
// keyboard never covers it (owner 23-12-2026): title on top, the middle scrolls (focus.ts brings the box being filled into view), buttons pinned below.
import type { ReactNode } from 'react';

const PLACE = {
  /** a form or a list: from the bottom on a phone, in the middle on a computer */ bottom: 'items-end sm:items-center',
  /** a card in the middle */ center: 'items-center p-6',
  /** above the phone keyboard (PIN) */ top: 'items-start px-4 pt-[12vh] sm:items-center sm:pt-0',
} as const;

export default function Sheet({ label, title, sub, close, onScrim, action, footer, children, place = 'bottom', z = 'z-50', width = 'max-w-lg', role = 'dialog', live, bare }: {
  label: string; title?: ReactNode; /** one line under the title */ sub?: ReactNode; close?: () => void; /** a tap outside; null = nothing happens. Default: close */ onScrim?: (() => void) | null;
  /** right side of the header; default "Close" when close is given */ action?: ReactNode; footer?: ReactNode; children: ReactNode; place?: keyof typeof PLACE; z?: string; width?: string;
  role?: 'dialog' | 'alertdialog' | 'group'; live?: 'assertive' | 'polite'; /** the children bring their own padding (green-tick card) */ bare?: boolean }) {
  const out = onScrim === undefined ? close : onScrim;
  return (
    <div className={`kb-sheet ui-scrim fixed inset-x-0 flex animate-[fadein_.2s_ease-out] justify-center print:hidden ${z} ${PLACE[place]}`} onClick={(e) => { e.stopPropagation(); out?.(); }}>
      <div role={role} aria-modal={role === 'group' ? undefined : true} aria-label={label} aria-live={live} data-kb-context={typeof title === 'string' ? title : undefined} onClick={(e) => e.stopPropagation()}
        className={`ui-sheet flex max-h-[96%] w-full flex-col ${width} ${place === 'bottom' ? 'sheet-up rounded-t-3xl sm:rounded-3xl' : 'sheet-pop rounded-3xl'}`}>
        {place === 'bottom' && <span aria-hidden className="ui-grip mx-auto mt-2 h-1 w-10 shrink-0 rounded-full sm:hidden" />}
        {title && <div className="flex shrink-0 items-center gap-2 p-4 pb-2">
          <div className="min-w-0 flex-1"><h2 className="text-lg font-bold">{title}</h2>{sub && <p className="ui-ink-2 text-sm">{sub}</p>}</div>
          {action !== undefined ? action : close && <button type="button" onClick={close} className="press btn-glass min-h-11 shrink-0 rounded-xl px-4 text-sm font-medium">Close</button>}
        </div>}
        <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${bare ? '' : `space-y-4 px-4 py-2 ${footer ? '' : 'pb-[calc(env(safe-area-inset-bottom)+1rem)]'}`}`}>{children}</div>
        {footer && <div className="kb-foot ui-hair shrink-0 space-y-2 border-t p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">{footer}</div>}
      </div>
    </div>);
}
