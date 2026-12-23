import { useSyncExternalStore } from 'react';

// iPhone: the decimal keypad has no Enter key, so after one value there was no way to go on to the next box
// (owner 12-12-2026: "inside the keyboard an Enter button should enter the value and jump to the next parameter").
// type="number" makes iOS show the numbers keyboard WITH a return key labelled Next / Done (enterKeyHint), and Enter already
// moves to the next box on every screen. Other phones keep the decimal keypad (their keypad has Enter).
const isIOS = () => typeof navigator !== 'undefined'
  && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
const never = () => () => {};

/** Props for a number box: spread on the <input>. 'numeric' = whole numbers (pieces, cylinders). */
export function useNumKeys(mode: 'decimal' | 'numeric' = 'decimal'): { inputMode?: 'decimal' | 'numeric'; type?: 'number'; step?: string } {
  const ios = useSyncExternalStore(never, isIOS, () => false);
  return ios ? { type: 'number', step: 'any' } : { inputMode: mode };
}
