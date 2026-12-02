'use client';
import { useState } from 'react';
/** A small photo preview; tap opens it full screen (tap again to close). */
export default function PhotoView({ src, alt, className = 'h-12 w-12', onError }: { src: string | null | undefined; alt: string; className?: string; onError?: () => void }) {
  const [big, setBig] = useState(false);
  if (!src) return null;
  return (
    <>
      <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setBig(true); }} aria-label={`Open ${alt}`} className={`${className} shrink-0 overflow-hidden rounded-lg bg-slate-200`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- signed / local photo */}
        <img src={src} alt={alt} className="h-full w-full object-cover" onError={onError} />
      </button>
      {big && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setBig(false); }} role="dialog" aria-label={alt}>
        {/* eslint-disable-next-line @next/next/no-img-element -- signed / local photo */}
        <img src={src} alt={alt} className="max-h-full max-w-full rounded-lg object-contain" />
      </div>}
    </>
  );
}
