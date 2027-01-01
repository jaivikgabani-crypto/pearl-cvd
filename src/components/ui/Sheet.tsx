'use client';
// The one sheet / dialog of the app (Pearl UI v1, docs/design-system.md), layer L3. It lives in the visible part of the screen, so the
// keyboard never covers it (owner 23-12-2026): title on top, the middle scrolls (focus.ts brings the box being filled into view), buttons pinned below.
import { type PointerEvent, type ReactNode, useRef } from 'react';
import { useSheetKeys } from '@/lib/sheetKeys';

const PLACE = {
  /** a form or a list: from the bottom on a phone, in the middle on a computer */ bottom: 'items-end sm:items-center',
  /** a card in the middle */ center: 'items-center p-6',
  /** above the phone keyboard (PIN) */ top: 'items-start px-4 pt-[12vh] sm:items-center sm:pt-0',
} as const;

/** a drag on the grip closes the sheet: a quarter of its height (at most 120px), or a quick flick of at least 40px */
export const dismissDrag = (dy: number, ms: number, height: number) => dy > Math.min(120, height / 4 || 120) || (dy > 40 && dy / Math.max(ms, 1) > 0.6);

export default function Sheet({ label, title, sub, close, onScrim, action, footer, children, place = 'bottom', z = 'z-50', width = 'max-w-lg', role = 'dialog', live, bare, tall }: {
  label: string; title?: ReactNode; /** one line under the title */ sub?: ReactNode; close?: () => void; /** a tap outside; null = nothing happens. Default: close */ onScrim?: (() => void) | null;
  /** right side of the header; default "Close" when close is given */ action?: ReactNode; footer?: ReactNode; children: ReactNode; place?: keyof typeof PLACE; z?: string; width?: string;
  role?: 'dialog' | 'alertdialog' | 'group'; live?: 'assertive' | 'polite'; /** the children bring their own padding (green-tick card) */ bare?: boolean; /** a fixed large height; the children scroll their own list (piece picker) */ tall?: boolean }) {
  const out = onScrim === undefined ? close : onScrim;
  // drag the grip down to close (phone): the panel follows 1:1; far or fast enough closes, else it settles back. Not when nothing may close it.
  const panel = useRef<HTMLDivElement>(null); const drag = useRef<{ y: number; t: number; dy: number } | null>(null);
  const move = (dy: number, settle: boolean) => { const el = panel.current; if (!el) return; el.classList.toggle('ui-settle', settle); el.style.transform = dy ? `translateY(${dy}px)` : ''; };
  const down = (e: PointerEvent<HTMLElement>) => { if (e.button) return; drag.current = { y: e.clientY, t: e.timeStamp, dy: 0 }; e.currentTarget.setPointerCapture?.(e.pointerId); };
  const follow = (e: PointerEvent) => { const d = drag.current; if (!d) return; d.dy = Math.max(0, e.clientY - d.y); move(d.dy, false); };
  const up = (e: PointerEvent) => {
    const d = drag.current; drag.current = null; if (!d) return;
    const far = dismissDrag(d.dy, e.timeStamp - d.t, panel.current?.offsetHeight ?? 0);
    move(0, true); if (far) out?.();
  };
  useSheetKeys(panel, out, role !== 'group');
  const grip = place === 'bottom' && !!out;
  return (
    <div className={`kb-sheet ui-scrim fixed inset-x-0 flex animate-[fadein_.2s_ease-out] justify-center print:hidden ${z} ${PLACE[place]}`} onClick={(e) => { e.stopPropagation(); out?.(); }}>
      <div ref={panel} tabIndex={-1} role={role} aria-modal={role === 'group' ? undefined : true} aria-label={label} aria-live={live} onClick={(e) => e.stopPropagation()}
        className={`ui-sheet flex max-h-[96%] w-full flex-col ${tall ? 'h-[min(94%,780px)]' : ''} ${width} ${place === 'bottom' ? 'sheet-up rounded-t-3xl sm:rounded-3xl' : 'sheet-pop rounded-3xl'}`}>
        {place === 'bottom' && <span aria-hidden data-grip={grip || undefined} {...(grip ? { onPointerDown: down, onPointerMove: follow, onPointerUp: up, onPointerCancel: () => { drag.current = null; move(0, true); } } : {})}
          className={`flex h-5 shrink-0 items-center justify-center sm:hidden ${grip ? 'ui-grab' : ''}`}><span className="ui-grip h-1 w-10 rounded-full" /></span>}
        {title && <div className="kb-head flex shrink-0 items-center gap-2 p-3 pb-2">
          <div className="min-w-0 flex-1"><h2 className="text-lg font-bold">{title}</h2>{sub && <p className="ui-ink-2 text-sm">{sub}</p>}</div>
          {action !== undefined ? action : close && <button type="button" onClick={close} className="press btn-glass min-h-11 shrink-0 rounded-xl px-4 text-sm font-medium">Close</button>}
        </div>}
        <div className={`min-h-0 flex-1 overscroll-contain ${tall ? 'flex flex-col px-3 pb-3' : `overflow-y-auto ${place === 'top' ? '' : 'kb-scroll'} ${bare ? '' : `space-y-4 px-3 py-2 ${footer ? '' : 'pb-[calc(env(safe-area-inset-bottom)+1rem)]'}`}`}`}>{children}</div>
        {footer && <div className="kb-foot ui-hair shrink-0 space-y-2 border-t p-3 pb-[calc(env(safe-area-inset-bottom)+1rem)]">{footer}</div>}
      </div>
    </div>);
}
