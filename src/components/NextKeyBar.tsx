'use client';
import { useEffect, useState } from 'react';

// iPhone number pads have no Enter / Next key (owner 12-12-2026: "after entering one parameter, next is not there").
// While a number box is focused on a touch phone, a bar sits just above the keypad: Next sends Enter to the box, so every
// screen moves on exactly as it does with Enter (reading tiles, height steppers, weights…); Done on the last box closes the keypad.
const isNumberBox = (el: Element | null): el is HTMLInputElement =>
  !!el && el.tagName === 'INPUT' && (/^(decimal|numeric)$/.test(el.getAttribute('inputmode') ?? '') || (el as HTMLInputElement).type === 'number');

export default function NextKeyBar() {
  const [box, setBox] = useState<HTMLInputElement | null>(null);
  const [top, setTop] = useState<number | null>(null);

  useEffect(() => {
    if (!window.matchMedia('(pointer: coarse)').matches) return;
    const onIn = (e: FocusEvent) => setBox(isNumberBox(e.target as Element) ? (e.target as HTMLInputElement) : null);
    // focus may move straight to the next box: only clear when nothing number-like has focus a moment later
    const onOut = () => setTimeout(() => { if (!isNumberBox(document.activeElement)) setBox(null); }, 50);
    document.addEventListener('focusin', onIn); document.addEventListener('focusout', onOut);
    return () => { document.removeEventListener('focusin', onIn); document.removeEventListener('focusout', onOut); };
  }, []);

  useEffect(() => {
    const vv = window.visualViewport; if (!box || !vv) return;
    const place = () => setTop(vv.offsetTop + vv.height);   // bottom edge of what is visible = top of the keypad
    place(); vv.addEventListener('resize', place); vv.addEventListener('scroll', place);
    return () => { vv.removeEventListener('resize', place); vv.removeEventListener('scroll', place); };
  }, [box]);

  if (!box || top == null) return null;
  const done = box.getAttribute('enterkeyhint') === 'done';
  const keep = (e: React.SyntheticEvent) => e.preventDefault();   // keep the keypad open while tapping the bar
  const go = () => {
    const ev = new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true });
    box.dispatchEvent(ev);
    if (done) box.blur();
  };
  return (
    <div className="fixed inset-x-0 z-[60] flex justify-end gap-2 border-t border-slate-200 bg-slate-100/95 px-3 py-1.5 backdrop-blur"
      style={{ top: top - 52 }} data-no-ack>
      <button type="button" onPointerDown={keep} onMouseDown={keep} onClick={() => box.blur()} className="h-10 rounded-lg px-4 text-sm font-medium text-slate-600">Close</button>
      <button type="button" onPointerDown={keep} onMouseDown={keep} onClick={go} aria-label={done ? 'Done' : 'Next field'}
        className="h-10 min-w-24 rounded-lg bg-sky-700 px-5 text-base font-semibold text-white">{done ? 'Done' : 'Next ↓'}</button>
    </div>);
}
