'use client';
// "Share" (phone: WhatsApp and the like) or "Download" (computer) for one photo; `small` = the round button on a thumbnail. Fixed dark-on-photo colours, as in the viewer.
import { useEffect, useRef, useState } from 'react';
import { photoFile, sendPhoto, sharesFiles } from '@/lib/sharePhoto';

type St = 'idle' | 'busy' | 'again' | 'bad';
export default function SharePhoto({ alt, get, small = false }: { alt: string; /** the sharpest copy that can be reached */ get: () => Promise<Blob | null>; small?: boolean }) {
  const [share] = useState(sharesFiles); const [st, setSt] = useState<St>('idle'); const file = useRef<File | null>(null); const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const tap = async () => {
    if (st === 'busy') return; setSt('busy'); let r: St = 'bad';
    try { const b = file.current ? null : await get(); const f = file.current ?? (b && photoFile(b, alt));
      if (!live.current) return;   // closed or swiped on while it loaded: nothing opens by itself
      if (f) { r = (await sendPhoto(f, share)) === 'again' ? 'again' : 'idle'; file.current = r === 'again' ? f : null; } } catch { r = 'bad'; }
    if (live.current) setSt(r);
  };
  const word = st === 'again' ? 'Ready: tap to send' : st === 'bad' ? 'No photo: try again' : st === 'busy' ? 'Loading…' : share ? 'Share' : 'Download';
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); void tap(); }} aria-label={`${word} · ${alt}`} aria-busy={st === 'busy'} title={word}
      className={small ? 'absolute bottom-0 right-0 grid h-11 w-11 place-items-end p-1' : 'flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-[rgba(255,255,255,0.5)] px-3 font-semibold text-[#fff]'}>
      <span className={small ? `grid h-8 w-8 place-items-center rounded-full text-[#fff] ${st === 'again' ? 'bg-[#047857]' : st === 'bad' ? 'bg-[#b91c1c]' : 'bg-[rgba(0,0,0,0.6)]'}` : ''}>
        {st === 'busy' ? <span aria-hidden className="block h-4 w-4 animate-spin rounded-full border-2 border-[rgba(255,255,255,0.3)] border-t-[#fff]" />
          : <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d={share ? 'M12 15V3M7.5 7.5 12 3l4.5 4.5M5 12v8h14v-8' : 'M12 3v12M7.5 10.5 12 15l4.5-4.5M5 20h14'} /></svg>}</span>
      {!small && word}
    </button>);
}
