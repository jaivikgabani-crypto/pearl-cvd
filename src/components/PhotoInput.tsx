'use client';
import { useEffect, useRef, useState } from 'react';
import { onPhotoState, type PhotoRef, type PhotoState, photoLinks, photoState, photoUrl, savePhoto, uploadPhoto } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { announce } from '@/lib/saved';
import { Spinner } from '@/components/ui';
import PhotoView from '@/components/PhotoView';
import type { PhotoInfo } from '@/lib/photoInfo';
import PhotoCrop from '@/components/PhotoCrop';

// compact: a small button for a table row (label is only read out, not shown); many: compact but keeps adding (owner 14-12-2026: several photos per reading)
export default function PhotoInput({ label, kind, value, onChange, required = false, compact = false, many = false, info }:
  { label: string; kind: string; value: PhotoRef[]; onChange: (v: PhotoRef[]) => void; required?: boolean; compact?: boolean; many?: boolean; /** about these photos, for the viewer's Info panel */ info?: PhotoInfo }) {
  const { boot } = useSession(); const cam = useRef<HTMLInputElement>(null); const gal = useRef<HTMLInputElement>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  // owner 19-12-2026: picked photos open the crop first (one or several); adding never waits for a save — the new photo shows a spinner
  const [crop, setCrop] = useState<File[] | null>(null); const [saving, setSaving] = useState(0);
  const latest = useRef(value); useEffect(() => { latest.current = value; }, [value]);   // a second pick while one saves keeps both
  const add = async (files: File[]) => {
    setSaving((n) => n + files.length); const refs: PhotoRef[] = [];
    try { for (const f of files) refs.push(await savePhoto(f, boot?.site.code ?? 'SITE', kind)); }
    catch (e) { announce({ level: 'fail', title: (e as Error)?.message || 'Photo not saved' }); }   // a photo that could not be prepared (0148)
    finally { if (refs.length) onChange([...latest.current, ...refs]); setSaving((n) => n - files.length); }
  };
  const multi = !compact || many; const room = multi || !value.length;
  // upload state per photo (owner 16-12-2026): it uploads as soon as it is picked; a restored draft's photos start again here
  const [st, setSt] = useState<Record<string, PhotoState | undefined>>({});
  useEffect(() => { value.forEach((p) => { if (!urls[p.id]) void photoUrl(p.id).then(async (u) => { const far = u ? null : (await photoLinks([p.path]).catch(() => null))?.[p.path];   // taken on another phone (a server draft, 0179)
    if (far) setSt((x) => ({ ...x, [p.id]: 'uploaded' })); if (u || far) setUrls((x) => ({ ...x, [p.id]: (u ?? far)! })); }); }); }, [value, urls]);
  const ids = value.map((p) => p.id).join(',');
  useEffect(() => {
    const list = ids ? ids.split(',') : [];
    const read = () => setSt((x) => Object.fromEntries(list.map((id) => [id, photoState(id) ?? x[id]])));
    list.forEach((id) => { if (!photoState(id) || photoState(id) === 'failed') void uploadPhoto(id); });
    const retry = () => list.forEach((id) => { if (photoState(id) === 'failed') void uploadPhoto(id); });
    read(); window.addEventListener('online', retry); const un = onPhotoState(read);
    return () => { un(); window.removeEventListener('online', retry); };
  }, [ids]);
  return (
    <div>
      {!compact && <div className="mb-1 text-sm font-medium">{label}{required && <span className="text-red-600"> *</span>}</div>}
      <div className={`flex flex-wrap ${compact ? 'gap-1' : 'gap-2'}`}>
        {value.map((p) => (
          <div key={p.id} className={`relative overflow-hidden bg-slate-200 ${compact ? 'h-11 w-11 rounded-lg' : 'h-20 w-20 rounded-xl'}`}>
            {urls[p.id] && <PhotoView src={urls[p.id]} alt={label} info={info} className="block h-full w-full rounded-none" />}
            <button type="button" onClick={() => onChange(value.filter((x) => x.id !== p.id))} aria-label="Remove photo"
                    className={`absolute right-0 top-0 rounded-bl-xl bg-black/60 text-white ${compact ? 'h-5 w-5 text-xs' : 'h-7 w-7'}`}>×</button>
            {st[p.id] === 'failed' ? <button type="button" onClick={() => void uploadPhoto(p.id)} aria-label="Photo not uploaded · retry"
                className={`absolute inset-x-0 bottom-0 bg-amber-500 font-semibold text-slate-950 ${compact ? 'text-[9px]' : 'py-0.5 text-xs'}`}>Retry</button>
              : <span role="img" aria-label={st[p.id] === 'uploaded' ? 'Photo uploaded' : 'Photo uploading'}
                className={`absolute bottom-0.5 left-0.5 flex items-center justify-center rounded-full ${compact ? 'h-4 w-4 text-[9px]' : 'h-5 w-5 text-xs'} ${st[p.id] === 'uploaded' ? 'bg-emerald-700 font-bold text-white' : 'bg-slate-900/70 text-white'}`}>
                {st[p.id] === 'uploaded' ? '✓' : <Spinner size={compact ? 10 : 12} current />}</span>}
          </div>))}
        {Array.from({ length: saving }, (_, k) => <div key={`s${k}`} role="img" aria-label="Photo saving" className={`flex items-center justify-center bg-slate-200 ${compact ? 'h-11 w-11 rounded-lg' : 'h-20 w-20 rounded-xl'}`}><Spinner size={compact ? 14 : 20} current /></div>)}
        {room && (compact
          ? <><button type="button" onClick={() => cam.current?.click()} aria-label={`${label} · Camera`} className="flex h-11 w-11 items-center justify-center rounded-lg border-2 border-dashed border-slate-400 text-lg">📷</button>
              <button type="button" onClick={() => gal.current?.click()} aria-label={`${label} · Gallery`} className="flex h-11 w-11 items-center justify-center rounded-lg border-2 border-dashed border-slate-400 text-lg">🖼️</button></>
          : <><button type="button" onClick={() => cam.current?.click()} aria-label={`${label} · Camera`} className="flex h-20 w-20 flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-400 text-xs font-medium text-slate-600">
                <span className="text-2xl" aria-hidden>📷</span>Camera</button>
              <button type="button" onClick={() => gal.current?.click()} aria-label={`${label} · Gallery`} className="flex h-20 w-20 flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-400 text-xs font-medium text-slate-600">
                <span className="text-2xl" aria-hidden>🖼️</span>Gallery</button></>)}
      </div>
      {/* the camera opens the back camera; the gallery picks one or several saved photos (owner 19-12-2026) */}
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => {
        const files = Array.from(e.target.files ?? []); e.target.value = ''; if (files.length) setCrop(files);
      }} />
      <input ref={gal} type="file" accept="image/*" multiple={multi} hidden onChange={(e) => {
        const files = Array.from(e.target.files ?? []); e.target.value = ''; if (files.length) setCrop(multi ? files : files.slice(0, 1));
      }} />
      {crop && <PhotoCrop files={crop} many={multi} onCancel={() => setCrop(null)} onDone={(f) => { setCrop(null); void add(f); }} />}
    </div>
  );
}
