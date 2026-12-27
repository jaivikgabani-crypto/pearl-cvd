'use client';
// The USB barcode gun types the label and presses Enter (owner 27-12-2026): the first pull must land in the scan field without a click. The field
// takes the focus when it opens and when the window comes back, and a key pressed while no field has the focus goes into it.
import { type RefObject, useEffect } from 'react';

const isField = (el: Element | null) => !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || (el as HTMLElement).isContentEditable);
/** a key that starts a label, not a shortcut or a button press */
export const startsLabel = (e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>) => /^[A-Za-z0-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey;
export const SCAN_AGAIN = 'pearl-scan';
/** `focus`: take the focus by itself (false on a phone, where it would open the keyboard). Stray keys are caught either way */
export function useGun(ref: RefObject<HTMLInputElement | null>, focus: boolean) {
  useEffect(() => {
    // a dialog on top (PIN, a picker) keeps its keys
    const free = () => { const d = document.querySelector('[role="dialog"], [role="alertdialog"]'); return !!ref.current && (!d || d.contains(ref.current)) && !isField(document.activeElement); };
    const take = () => { if (free()) ref.current!.focus({ preventScroll: true }); };
    const key = (e: KeyboardEvent) => { if (startsLabel(e)) take(); };   // focused before the letter is typed, so the letter lands in the field
    const back = () => { if (focus) take(); }; const again = () => { ref.current?.focus(); ref.current?.select(); };
    back(); window.addEventListener('keydown', key, true); window.addEventListener('focus', back); window.addEventListener(SCAN_AGAIN, again);
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('focus', back); window.removeEventListener(SCAN_AGAIN, again); };
  }, [ref, focus]);
}
