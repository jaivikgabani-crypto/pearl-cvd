'use client';
// The photos of the opened group, to send several in one message (owner 27-12-2026): the opened one is ticked, "Select all" ticks the rest.
// The ticked photos load while the person still chooses: iOS opens its share sheet only right after a tap, so the files must be there by then.
import { useEffect, useMemo, useRef, useState } from 'react';
import { photoFile, uniqueNames } from '@/lib/sharePhoto';
import type { GalleryPhoto } from './PhotoView';
import SharePhoto, { barBtn } from './SharePhoto';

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
    <div role="group" aria-label="Photos to share" onClick={(e) => e.stopPropagation()} className="fixed inset-x-0 bottom-0 z-[62] mx-auto flex max-h-[80dvh] w-full max-w-lg flex-col gap-3 rounded-t-3xl bg-[#0f172a] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-[#fff] shadow-2xl ring-1 ring-[rgba(255,255,255,0.2)]">
      <div className="flex items-center justify-between gap-2"><p className="min-w-0 font-semibold tabular-nums">{sel.length} of {list.length} photos<span role="status" className="block text-xs font-normal text-[rgba(255,255,255,0.75)]">{!sel.length ? 'Tap the photos to send' : waits ? `Getting ready: ${sel.length - waits} of ${sel.length}` : 'Ready to send'}</span></p>
        <button type="button" aria-pressed={all} onClick={() => setSel(all ? [] : list.map((_, i) => i))} className={barBtn}>{all ? 'Clear all' : 'Select all'}</button></div>
      <div className="grid min-h-0 grid-cols-4 gap-2 overflow-y-auto overscroll-contain p-0.5 sm:grid-cols-5">{list.map((p, i) => { const on = sel.includes(i); return (
        <button key={i} type="button" role="checkbox" aria-checked={on} aria-label={`${i + 1}. ${p.alt}`} onClick={() => tick(i)} className={`relative aspect-square overflow-hidden rounded-lg bg-[#334155] ${on ? 'ring-2 ring-[#38bdf8]' : 'opacity-60'}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- signed / local photo */}
          <img src={p.src} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
          <span aria-hidden className={`absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full border-2 border-[#fff] text-sm font-bold leading-none ${on ? 'bg-[#0369a1]' : 'bg-[rgba(0,0,0,0.5)]'}`}>{on ? '✓' : ''}</span></button>); })}</div>
      <div className="flex gap-2"><button type="button" onClick={close} className={`${barBtn} min-h-12`}>Back</button>
        <SharePhoto key={key} count={sel.length} alt={`${sel.length} photo${sel.length === 1 ? '' : 's'}`} get={files} className="min-h-12 min-w-0 flex-1 bg-[#0369a1]" /></div>
    </div>);
}
