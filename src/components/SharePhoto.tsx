'use client';
// "Share" (phone: WhatsApp and the like) or "Download" (computer), only inside the full-screen viewer (owner 27-12-2026). One photo goes at once; ShareTray gives it the photos
// that were ticked, and they go together in one message. Fixed dark-on-photo colours, as in the viewer.
import { useEffect, useRef, useState } from 'react';
import { sendPhotos, sharesFiles } from '@/lib/sharePhoto';

type St = 'idle' | 'busy' | 'again' | 'many' | 'bad';
export const barBtn = 'flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[rgba(255,255,255,0.5)] px-3 font-semibold text-[#fff] disabled:opacity-40';
export function ShareIcon({ share }: { share: boolean }) {
  return <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d={share ? 'M12 15V3M7.5 7.5 12 3l4.5 4.5M5 12v8h14v-8' : 'M12 3v12M7.5 10.5 12 15l4.5-4.5M5 20h14'} /></svg>;
}
/** on this device the button shares (phone) or saves (computer) */
export const useShares = () => useState(sharesFiles)[0];

export default function SharePhoto({ alt, get, count, primary, className = '' }: { /** the one action of a sheet (ShareTray); otherwise a viewer-bar button */ primary?: boolean; alt: string; /** the files that go, sharpest copy that can be reached; null = one of them could not be loaded */ get: () => Promise<File[] | null>; /** the tray: how many are ticked */ count?: number; className?: string }) {
  const share = useShares(); const [st, setSt] = useState<St>('idle'); const files = useRef<File[] | null>(null); const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const tap = async () => {
    if (st === 'busy') return; setSt('busy'); let r: St = 'bad';
    try { const f = files.current ?? await get();
      if (!live.current) return;   // closed, swiped on or ticked differently while it loaded: nothing opens by itself
      if (f?.length) { const x = await sendPhotos(f, share); r = x === 'done' ? 'idle' : x; files.current = r === 'again' ? f : null; } } catch { r = 'bad'; }
    if (live.current) setSt(r);
  };
  const word = st === 'again' ? 'Ready: tap to send' : st === 'many' ? 'Too many at once: tick fewer' : st === 'bad' ? `${count && count > 1 ? 'Not all loaded' : 'No photo'}: try again` : st === 'busy' ? 'Loading…' : `${share ? 'Share' : 'Download'}${count == null ? '' : ` (${count})`}`;
  return (
    <button type="button" disabled={count === 0} onClick={(e) => { e.stopPropagation(); void tap(); }} aria-label={`${word} · ${alt}`} aria-busy={st === 'busy'} className={primary ? `press flex h-12 items-center justify-center gap-1.5 rounded-xl px-3 font-medium ${st === 'again' ? 'btn-ok' : 'btn-liquid'} ${className}` : `${barBtn} ${className} ${st === 'again' ? 'bg-[#047857]' : ''}`}>
      {st === 'busy' ? <span aria-hidden className="block h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent" /> : <ShareIcon share={share} />}{word}
    </button>);
}
