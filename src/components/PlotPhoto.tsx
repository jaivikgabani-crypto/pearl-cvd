'use client';
// The plotting photo beside the rows (owner 24-12-2026): small first, "Show large here" opens it in the page so the rows can be set while looking
// at it; a tap on the photo opens it full screen with pinch zoom (PhotoView).
import { useEffect, useState } from 'react';
import PhotoView from './PhotoView';
import { photoLinks, photoUrl } from '@/lib/photos';

export default function PlotPhoto({ photo, src, alt }: { /** a photo of this form (still on the phone, or in the store) */ photo?: { id: string; path: string } | null; /** or a link that is already here */ src?: string | null; alt: string }) {
  const [big, setBig] = useState(false); const [got, setGot] = useState<{ id: string; url: string } | null>(null);
  const id = photo?.id, path = photo?.path;
  useEffect(() => { if (!id || !path) return; let on = true; let made: string | null = null;
    void (async () => { const local = await photoUrl(id).catch(() => null); if (local) made = local; const url = local ?? (await photoLinks([path]).catch(() => ({} as Record<string, string>)))[path];
      if (on && url) setGot({ id, url }); else if (made) URL.revokeObjectURL(made); })();
    return () => { on = false; if (made) URL.revokeObjectURL(made); }; }, [id, path]);
  const url = id ? (got?.id === id ? got.url : null) : src; if (!url) return null;
  return (
    <div className={big ? 'space-y-2' : 'flex items-center gap-3'} aria-label="Plotting photo" role="group">
      <PhotoView src={url} path={path} alt={alt} fit={big ? 'contain' : 'cover'} className={big ? 'block h-[min(70vh,24rem)] w-full rounded-xl bg-slate-500/10' : 'block h-20 w-20 shrink-0 rounded-xl'} />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 text-sm">
        <button type="button" aria-expanded={big} onClick={() => setBig(!big)} className="press min-h-11 rounded-xl px-3 font-semibold text-slate-900 ring-1 ring-inset ring-slate-300">{big ? 'Make it small' : 'Show large here'}</button>
        <span className="text-xs text-slate-600">Tap the photo for full screen and zoom.</span></div>
    </div>);
}
