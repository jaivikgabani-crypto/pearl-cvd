'use client';
import { useEffect, useRef, useState } from 'react';
import { type PhotoRef, photoUrl, savePhoto } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { Spinner } from '@/components/ui';

// compact: a small button for a table row (label is only read out, not shown)
export default function PhotoInput({ label, kind, value, onChange, required = false, compact = false }:
  { label: string; kind: string; value: PhotoRef[]; onChange: (v: PhotoRef[]) => void; required?: boolean; compact?: boolean }) {
  const { boot } = useSession(); const ref = useRef<HTMLInputElement>(null);
  const [urls, setUrls] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false);
  useEffect(() => { value.forEach((p) => { if (!urls[p.id]) void photoUrl(p.id).then((u) => u && setUrls((x) => ({ ...x, [p.id]: u }))); }); }, [value, urls]);
  return (
    <div>
      {!compact && <div className="mb-1 text-sm font-medium">{label}{required && <span className="text-red-600"> *</span>}</div>}
      <div className={`flex flex-wrap ${compact ? 'gap-1' : 'gap-2'}`}>
        {value.map((p) => (
          <div key={p.id} className={`relative overflow-hidden bg-slate-200 ${compact ? 'h-11 w-11 rounded-lg' : 'h-20 w-20 rounded-xl'}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
            {urls[p.id] && <img src={urls[p.id]} alt={label} className="h-full w-full object-cover" />}
            <button type="button" onClick={() => onChange(value.filter((x) => x.id !== p.id))} aria-label="Remove photo"
                    className={`absolute right-0 top-0 rounded-bl-xl bg-black/60 text-white ${compact ? 'h-5 w-5 text-xs' : 'h-7 w-7'}`}>×</button>
          </div>))}
        {compact ? (!value.length && <button type="button" onClick={() => ref.current?.click()} disabled={busy} aria-label={label}
                className="flex h-11 w-11 items-center justify-center rounded-lg border-2 border-dashed border-slate-400 text-lg">{busy ? '…' : '📷'}</button>)
        : <button type="button" onClick={() => ref.current?.click()} disabled={busy}
                className="flex h-20 w-20 flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-400 text-xs text-slate-600">
          <span className="text-2xl">📷</span>{busy ? <Spinner size={22} current /> : 'Add'}
        </button>}
      </div>
      <input ref={ref} type="file" accept="image/*" capture="environment" multiple={!compact} hidden onChange={async (e) => {
        const files = Array.from(e.target.files ?? []); if (!files.length) return; setBusy(true);
        const refs: PhotoRef[] = [];
        for (const f of files) refs.push(await savePhoto(f, boot?.site.code ?? 'SITE', kind));
        onChange([...value, ...refs]); setBusy(false); e.target.value = '';
      }} />
    </div>
  );
}
