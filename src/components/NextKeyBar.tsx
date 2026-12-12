'use client';
import { useEffect } from 'react';

// iPhone number pads have no Enter key; the ✓ on the bar above the keypad only takes the focus away (owner 12-12-2026:
// "click the tick to enter the value and jump to the next"). So when a number box loses focus on a touch phone with no tap
// anywhere on the page and no other box taking over, that was the ✓: Enter is sent to the box, and every screen moves on
// exactly as it does with Enter (reading tiles, height steppers, weights…). On the last box it just closes the keypad.
const isNumberBox = (el: EventTarget | null): el is HTMLInputElement =>
  el instanceof HTMLInputElement && (/^(decimal|numeric)$/.test(el.getAttribute('inputmode') ?? '') || el.type === 'number');

export default function NextKeyBar() {
  useEffect(() => {
    if (!window.matchMedia('(pointer: coarse)').matches) return;
    let lastTouch = 0; let moving = false;
    const touched = () => { lastTouch = Date.now(); };
    const onOut = (e: FocusEvent) => {
      const t = e.target;
      if (moving || !isNumberBox(t) || e.relatedTarget) return;            // the iOS ↑ ↓ arrows / another box: nothing to do
      if (Date.now() - lastTouch < 600 || document.visibilityState !== 'visible') return;   // a tap on the page, or the app left
      if (!t.isConnected) return;
      moving = true;
      // synchronously, while the keypad is still up, so the next box keeps it open
      try { t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true })); } finally { moving = false; }
    };
    document.addEventListener('touchstart', touched, { capture: true, passive: true });
    document.addEventListener('pointerdown', touched, { capture: true, passive: true });
    document.addEventListener('focusout', onOut, true);
    return () => {
      document.removeEventListener('touchstart', touched, { capture: true });
      document.removeEventListener('pointerdown', touched, { capture: true });
      document.removeEventListener('focusout', onOut, true);
    };
  }, []);
  return null;
}
