'use client';
// A sheet as the keyboard and a screen reader expect it: Escape closes the top one, focus moves into it and back to where it was, and the page
// under it does not scroll. A `group` sheet (the green-tick card) is not modal and takes none of this.
import { type RefObject, useEffect, useRef } from 'react';

const stack: object[] = [];
/** a photo viewer, cropper or scanner over the sheet takes Escape itself */
const viewerOnTop = () => [...document.querySelectorAll('[role="dialog"]:not(.ui-sheet)')].some((d) => d.getClientRects().length > 0);
export function useSheetKeys(panel: RefObject<HTMLElement | null>, close: (() => void) | null | undefined, modal: boolean) {
  const out = useRef(close); out.current = close;
  useEffect(() => {
    if (!modal) return;
    const me = {}; stack.push(me);
    const before = document.activeElement as HTMLElement | null; const el = panel.current;
    if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });   // a box that focused itself keeps it
    const root = document.documentElement; if (stack.length === 1) root.style.overflow = 'hidden';
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && stack[stack.length - 1] === me && out.current && !viewerOnTop()) { e.preventDefault(); out.current(); } };
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key); stack.splice(stack.indexOf(me), 1);
      if (!stack.length) root.style.overflow = '';
      // back to where it was, unless something else took the focus meanwhile (the scan box)
      const a = document.activeElement; if (before?.isConnected && (!a || a === document.body || el?.contains(a))) before.focus({ preventScroll: true });
    };
  }, [modal, panel]);
}
