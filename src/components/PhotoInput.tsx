'use client';
import { useEffect, useRef, useState } from 'react';
import { onPhotoState, type PhotoRef, type PhotoState, photoState, photoUrl, savePhoto, uploadPhoto } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { Spinner } from '@/components/ui';
import PhotoView from '@/components/PhotoView';
import PhotoCrop from '@/components/PhotoCrop';

// compact: a small button for a table row (label is only read out, not shown); many: compact but keeps adding (owner 14-12-2026: several photos per reading)
export default function PhotoInput({ label, kind, value, onChange, required = false, compact = false, many = false }:
  { label: string; kind: string; value: PhotoRef[]; onChange: (v: PhotoRef[]) => void; required?: boolean; compact?: boolean; many?: boolean }) {
  const { boot } = useSession(); const ref = useRef<HTMLInputElement>(null);
  const [urls, setUrls] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false);
  const [crop, setCrop] = useState<File | null>(null);   // one photo picked: crop it first (owner 16-12-2026); several = bulk, no crop
  const add = async (files: File[]) => {
    setBusy(true); const refs: PhotoRef[] = [];
    try { for (const f of files) refs.push(await savePhoto(f, boot?.site.code ?? 'SITE', kind)); }
    finally { if (refs.length) onChange([...value, ...refs]); setBusy(false); }
  };
  useEffect(() => { value.forEach((p) => { if (!urls[p.id]) void photoUrl(p.id).then((u) => u && setUrls((x) => ({ ...x, [p.id]: u }))); }); }, [value, urls]);
  // upload state per photo (owner 16-12-2026): it uploads as soon as it is picked; a restored draft's photos start again here
  const [st, setSt] = useState<Record<string, PhotoState | undefined>>({});
  const ids = value.map((p) => p.id).join(',');
  useEffect(() => {
    const list = ids ? ids.split(',') : [];
    const read = () => setSt(Object.fromEntries(list.map((id) => [id, photoState(id)])));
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
            {urls[p.id] && <PhotoView src={urls[p.id]} alt={label} className="block h-full w-full rounded-none" />}
            <button type="button" onClick={() => onChange(value.filter((x) => x.id !== p.id))} aria-label="Remove photo"
                    className={`absolute right-0 top-0 rounded-bl-xl bg-black/60 text-white ${compact ? 'h-5 w-5 text-xs' : 'h-7 w-7'}`}>×</button>
            {st[p.id] === 'failed' ? <button type="button" onClick={() => void uploadPhoto(p.id)} aria-label="Photo not uploaded · retry"
                className={`absolute inset-x-0 bottom-0 bg-amber-500 font-semibold text-slate-950 ${compact ? 'text-[9px]' : 'py-0.5 text-xs'}`}>Retry</button>
              : <span role="img" aria-label={st[p.id] === 'uploaded' ? 'Photo uploaded' : 'Photo uploading'}
                className={`absolute bottom-0.5 left-0.5 flex items-center justify-center rounded-full ${compact ? 'h-4 w-4 text-[9px]' : 'h-5 w-5 text-xs'} ${st[p.id] === 'uploaded' ? 'bg-emerald-700 font-bold text-white' : 'bg-slate-900/70 text-white'}`}>
                {st[p.id] === 'uploaded' ? '✓' : <Spinner size={compact ? 10 : 12} current />}</span>}
          </div>))}
        {compact ? ((many || !value.length) && <button type="button" onClick={() => ref.current?.click()} disabled={busy} aria-label={label}
                className="flex h-11 w-11 items-center justify-center rounded-lg border-2 border-dashed border-slate-400 text-lg">{busy ? '…' : many && value.length ? '＋' : '📷'}</button>)
        : <button type="button" onClick={() => ref.current?.click()} disabled={busy}
                className="flex h-20 w-20 flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-400 text-xs text-slate-600">
          <span className="text-2xl">📷</span>{busy ? <Spinner size={22} current /> : 'Add'}
        </button>}
      </div>
      <input ref={ref} type="file" accept="image/*" capture="environment" multiple={!compact || many} hidden onChange={async (e) => {
        const files = Array.from(e.target.files ?? []); e.target.value = ''; if (!files.length) return;
        if (files.length === 1) setCrop(files[0]); else await add(files);
      }} />
      {crop && <PhotoCrop file={crop} onCancel={() => setCrop(null)} onDone={(f) => { setCrop(null); void add([f]); }} />}
    </div>
  );
}
