'use client';
// The one drag-to-pick gesture (PR #175, owner 29-12-2026): "Only some now" on laser and polish, and the holder maps where several pieces are
// ticked. A finger or mouse dragged over the tiles picks every tile it passes; started on a picked tile it takes them off.
// A tile is any element with data-pick="<key>". Only a press that starts on a tile drags; anywhere else the page scrolls as always.
import { type PointerEvent, useCallback, useRef } from 'react';
import { paint } from './pickRange';

const STEP = 8;   // px: a fast swipe is walked in steps this small, so no tile between two events is jumped over

export function useDragPick(all: string[], picked: string[], set: (keys: string[]) => void) {
  // one drag: what it does (pick or take off) is decided by the tile it starts on. `tap`: the tile whose click the press has already done
  const drag = useRef<{ id: number; on: boolean; keys: string[]; x: number; y: number } | null>(null); const tap = useRef<string | null>(null);
  const brush = (key: string) => { const d = drag.current!; const next = paint(all, d.keys, key, d.on); if (next.length === d.keys.length) return; d.keys = next; set(next); };
  const tileAt = (grid: Element, x: number, y: number) => { const t = document.elementFromPoint(x, y)?.closest('[data-pick]'); return t && grid.contains(t) ? t.getAttribute('data-pick') : null; };
  const onPointerDown = (e: PointerEvent<Element>) => {
    const key = (e.target as Element).closest('[data-pick]')?.getAttribute('data-pick'); if (!key || e.button !== 0 || !e.isPrimary) return;
    drag.current = { id: e.pointerId, on: !picked.includes(key), keys: picked, x: e.clientX, y: e.clientY }; tap.current = key; brush(key);
  };
  const onPointerMove = (e: PointerEvent<Element>) => {
    const d = drag.current; if (!d || d.id !== e.pointerId) return;
    if (!(e.buttons & 1)) { drag.current = null; return; }   // the mouse was let go outside the grid
    const n = Math.max(1, Math.ceil(Math.hypot(e.clientX - d.x, e.clientY - d.y) / STEP));
    for (let i = 1; i <= n; i++) { const key = tileAt(e.currentTarget, d.x + ((e.clientX - d.x) * i) / n, d.y + ((e.clientY - d.y) * i) / n); if (key) brush(key); }
    d.x = e.clientX; d.y = e.clientY;
  };
  const end = () => { drag.current = null; };
  // the page must not scroll under a finger that is picking: CSS touch-action is not honoured on shapes inside an SVG, so the move is stopped here
  const attach = useCallback((el: Element | null) => {
    if (!el) return;
    const stop = (e: Event) => { if (drag.current) e.preventDefault(); };
    el.addEventListener('touchmove', stop, { passive: false });
    return () => el.removeEventListener('touchmove', stop);
  }, []);
  return {
    /** on the element that holds the tiles */
    bind: { onPointerDown, onPointerMove, onPointerUp: end, onPointerCancel: end },
    attach,
    /** on a tile's click: the press has already done it; keyboard and screen reader come only this way */
    click: (key: string) => { if (tap.current === key) { tap.current = null; return; } set(picked.includes(key) ? picked.filter((k) => k !== key) : [...picked, key]); },
    /** on a tile's keydown */
    typed: () => { tap.current = null; },
  };
}
