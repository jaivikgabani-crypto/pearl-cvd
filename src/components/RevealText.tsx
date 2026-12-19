'use client';
// Text cut with "…" on a card (owner 19-12-2026): on a PC, pointing at it shows the whole text; on a phone, a tap shows it (a second
// tap or a tap elsewhere hides it). The full text floats over the card, so nothing below moves. Text that fits does nothing.
import { type ReactNode, useEffect, useRef, useState } from 'react';

export default function RevealText({ children, text, className = '' }: { children: ReactNode; /** the full text for the bubble (default: the text shown) */ text?: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null); const [open, setOpen] = useState(false); const [full, setFull] = useState('');
  const cut = () => { const el = ref.current; if (!el || el.scrollWidth <= el.clientWidth + 1) return false; setFull(text ?? el.textContent ?? ''); return true; };
  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => { if (!ref.current?.parentElement?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', off); return () => document.removeEventListener('pointerdown', off);
  }, [open]);
  return (
    <span className="relative block min-w-0 max-w-full">
      <span ref={ref} title={text} className={`block truncate ${className}`}
        onPointerEnter={(e) => { if (e.pointerType === 'mouse' && cut()) setOpen(true); }}
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') setOpen(false); }}
        onClick={(e) => { if (e.nativeEvent instanceof PointerEvent && e.nativeEvent.pointerType === 'mouse') return;
          if (open || cut()) { e.preventDefault(); e.stopPropagation(); setOpen((o) => !o); } }}>{children}</span>
      {open && <span role="tooltip" className="absolute left-0 top-full z-30 mt-1 w-max max-w-[min(18rem,80vw)] whitespace-normal break-words rounded-lg bg-slate-900 px-2 py-1 text-xs font-medium text-white shadow-lg">{full}</span>}
    </span>);
}
