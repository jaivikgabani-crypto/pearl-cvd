'use client';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
/** A small photo preview; tap opens it full screen inside the app, with a ✕ to close (owner 14-12-2026: "a cross to close it,
 *  everywhere; photos open inside the app, not in another link"). Tapping outside the photo or Esc also closes it.
 *  `full` is a sharper copy shown when opened (falls back to `src`). */
export default function PhotoView({ src, full, alt, className = 'h-12 w-12', onError }: { src: string | null | undefined; full?: string | null; alt: string; className?: string; onError?: () => void }) {
  const [big, setBig] = useState(false);
  useEffect(() => {
    if (!big) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setBig(false); };
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = prev; };
  }, [big]);
  if (!src) return null;
  const close = (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); setBig(false); };
  return (
    <>
      <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setBig(true); }} aria-label={`Open ${alt}`} className={`${className} shrink-0 overflow-hidden rounded-lg bg-slate-200`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- signed / local photo */}
        <img src={src} alt={alt} className="h-full w-full object-cover" onError={onError} />
      </button>
      {big && createPortal(<div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-3 pt-16" onClick={close} role="dialog" aria-modal="true" aria-label={alt}>
        {/* eslint-disable-next-line @next/next/no-img-element -- signed / local photo */}
        <img src={full || src} alt={alt} className="max-h-full max-w-full rounded-lg object-contain" onClick={(e) => e.stopPropagation()} />
        <button type="button" onClick={close} aria-label="Close photo" autoFocus
                className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] flex h-12 w-12 items-center justify-center rounded-full border-2 border-[rgba(255,255,255,0.6)] bg-black/60 text-white shadow-lg">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>, document.body)}
    </>
  );
}
