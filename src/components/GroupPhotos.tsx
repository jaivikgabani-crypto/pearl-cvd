'use client';
// The group photo(s) of a lot sent by the laser or by polish: the newest big, the older ones small beside it.
import { useEffect, useState } from 'react';
import PhotoView from '@/components/PhotoView';
import { photoLinks } from '@/lib/photos';

export default function GroupPhotos({ photos, alt }: { photos: string[]; alt: string }) {
  const [src, setSrc] = useState<Record<string, string>>({}); const [full, setFull] = useState<Record<string, string>>({}); const key = photos.join('|');
  useEffect(() => { const p = key ? key.split('|') : []; if (!p.length) return; let on = true;
    void Promise.all([photoLinks(p), photoLinks(p, 'original')]).then(([a, b]) => { if (on) { setSrc(a); setFull(b); } }).catch(() => {}); return () => { on = false; }; }, [key]);
  return (
    <div className="flex gap-2 overflow-x-auto" data-photo-group>{photos.map((p, k) => (src[p]
      ? <PhotoView key={p} src={src[p]} full={full[p]} alt={`${alt} ${k + 1}`} className={`block shrink-0 rounded-xl ${k ? 'h-24 w-24' : 'h-48 w-full'}`} />
      : <div key={p} role="img" aria-label="Group photo loading" className={`shrink-0 rounded-xl bg-slate-200 ${k ? 'h-24 w-24' : 'h-48 w-full'}`} />))}</div>);
}
