'use client';
// The photos of the opened group, to send several in one message (owner 27-12-2026): the opened one is ticked, "Select all" ticks the rest.
// The ticked photos load while the person still chooses: iOS opens its share sheet only right after a tap, so the files must be there by then.
import { useEffect, useMemo, useRef, useState } from 'react';
import { photoFile, uniqueNames } from '@/lib/sharePhoto';
import type { GalleryPhoto } from './PhotoView';
import SharePhoto from './SharePhoto';
import { Button } from './ui/Button';
import Sheet from './ui/Sheet';

const AT_ONCE = 3;
export default function ShareTray({ list, start, get, close }: { list: GalleryPhoto[]; start: number; get: (i: number, signal: AbortSignal) => Promise<Blob | null>; close: () => void }) {
  const [sel, setSel] = useState<number[]>([start]); const [ready, setReady] = useState<ReadonlySet<number>>(new Set());
  const got = useRef(new Map<number, Promise<File | null>>()); const line = useRef<{ busy: number; wait: (() => void)[] }>({ busy: 0, wait: [] }); const ctl = useRef<AbortController | null>(null); const read = useRef(get);
  useEffect(() => { read.current = get; });
  useEffect(() => { const c = new AbortController(); const g = got.current; ctl.current = c; return () => { c.abort(); g.clear(); }; }, []);
  const file = (i: number) => {
    const have = got.current.get(i); if (have) return have; const q = line.current; const signal = ctl.current!.signal;
    const p = (async () => { if (q.busy >= AT_ONCE) await new Promise<void>((r) => q.wait.push(r)); q.busy++;
      try { const b = signal.aborted ? null : await read.current(i, signal); if (b && !signal.aborted) { setReady((s) => new Set(s).add(i)); return photoFile(b, list[i].alt); } } catch { /* asked again by the next tap */ } finally { q.busy--; q.wait.shift()?.(); }
      got.current.delete(i); return null; })();
    got.current.set(i, p); return p;
  };
  const key = sel.join(); const all = sel.length === list.length;
  useEffect(() => { for (const i of key ? key.split(',').map(Number) : []) void file(i); }, [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  const waits = useMemo(() => sel.filter((i) => !ready.has(i)).length, [sel, ready]);
  const files = async () => { const f = await Promise.all(sel.map(file)); return f.every((x): x is File => !!x) ? uniqueNames(f) : null; };
  const tick = (i: number) => setSel((s) => (s.includes(i) ? s.filter((x) => x !== i) : [...s, i].sort((a, b) => a - b)));
  return (
    <Sheet role="group" label="Photos to share" z="z-[62]" close={close}
      title={<span className="tabular-nums">{sel.length} of {list.length} photos</span>}
      sub={<span role="status">{!sel.length ? 'Tap the photos to send' : waits ? `Getting ready: ${sel.length - waits} of ${sel.length}` : 'Ready to send'}</span>}
      action={<Button kind="secondary" pressed={all} onClick={() => setSel(all ? [] : list.map((_, i) => i))} className="h-11 px-3 text-sm">{all ? 'Clear all' : 'Select all'}</Button>}
      footer={<div className="flex gap-2"><Button kind="secondary" onClick={close}>Back</Button>
        <SharePhoto primary key={key} count={sel.length} alt={`${sel.length} photo${sel.length === 1 ? '' : 's'}`} get={files} className="min-w-0 flex-1" /></div>}>
      <div className="grid grid-cols-4 gap-2 p-0.5 sm:grid-cols-5">{list.map((p, i) => { const on = sel.includes(i); return (
        <button key={i} type="button" role="checkbox" aria-checked={on} aria-label={`${i + 1}. ${p.alt}`} onClick={() => tick(i)} className={`relative aspect-square overflow-hidden rounded-xl bg-slate-500/10 ${on ? 'ring-2 ring-[var(--ink-1)]' : 'opacity-60'}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- signed / local photo */}
          <img src={p.src} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
          <span aria-hidden className={`absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full border-2 border-[#fff] text-sm font-bold leading-none ${on ? 'bg-[var(--primary)] text-[var(--on-primary)]' : 'bg-[rgba(0,0,0,0.5)]'}`}>{on ? '✓' : ''}</span></button>); })}</div>
    </Sheet>);
}
