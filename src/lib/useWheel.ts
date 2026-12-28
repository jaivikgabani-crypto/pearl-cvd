import { type RefObject, useEffect, useRef } from 'react';

/** For an element with its own finger gestures (photo viewer, cropper): the wheel over it, with the page and the browser's own zoom held still (React's
 *  onWheel cannot stop them). touchmove is stopped too: with touch-action alone Chromium still counts a flick, and swallows the next tap on a button. */
export function useWheel(ref: RefObject<HTMLElement | null>, on: (e: WheelEvent) => void) {
  const fn = useRef(on); useEffect(() => { fn.current = on; });
  useEffect(() => { const el = ref.current; if (!el) return; const wheel = (e: WheelEvent) => { e.preventDefault(); fn.current(e); }, touch = (e: TouchEvent) => { if (e.cancelable) e.preventDefault(); };
    el.addEventListener('wheel', wheel, { passive: false }); el.addEventListener('touchmove', touch, { passive: false }); return () => { el.removeEventListener('wheel', wheel); el.removeEventListener('touchmove', touch); }; }, [ref]);
}
