'use client';
// The latest cycle RESULT photo of a batch or chocolate (owner 20-12-2026): on /batches cards, the batch page and the laser job card,
// so everyone sees the most recent condition of that lot. One result_thumbs (0134) call per 30 ms of asks + one photoLinks signing call.
import { useEffect, useState } from 'react';
import PhotoView from '@/components/PhotoView';
import type { PhotoInfo } from '@/lib/photoInfo';
import { photoLinks } from '@/lib/photos';
import { supabase } from '@/lib/supabase';

type Kind = 'batch' | 'chocolate';
export type ResultThumb = { src: string; full: string | null; cycle_no: number | null; taken_at: string } | null;
const cache = new Map<string, ResultThumb>(); const subs = new Map<string, Set<() => void>>();
let queue = new Set<string>(); let timer: ReturnType<typeof setTimeout> | null = null;

async function flush() {
  const keys = [...queue]; queue = new Set(); timer = null; if (!keys.length) return;
  const ids = (k: Kind) => keys.filter((x) => x.startsWith(`${k}:`)).map((x) => x.slice(k.length + 1));
  try {
    const { data, error } = await supabase().rpc('result_thumbs', { p_batches: ids('batch'), p_chocolates: ids('chocolate') });
    if (error) throw error;
    const got = (data ?? {}) as Record<string, { path: string; cycle_no: number | null; taken_at: string }>;
    const paths = [...new Set(Object.values(got).map((x) => x.path))];
    const [small, big] = paths.length ? await Promise.all([photoLinks(paths), photoLinks(paths, 'original')]) : [{}, {}] as Record<string, string>[];
    for (const k of keys) { const r = got[k.split(':')[1]]; cache.set(k, r && small[r.path] ? { src: small[r.path], full: big[r.path] ?? null, cycle_no: r.cycle_no, taken_at: r.taken_at } : null); }
  } catch { for (const k of keys) cache.set(k, null); }
  for (const k of keys) subs.get(k)?.forEach((f) => f());
}

/** undefined while loading, null when there is no result photo */
export function useResultThumb(kind: Kind, id: string | null | undefined): ResultThumb | undefined {
  const key = id ? `${kind}:${id}` : ''; const [, bump] = useState(0);
  useEffect(() => {
    if (!key) return; const f = () => bump((n) => n + 1);
    if (!subs.has(key)) subs.set(key, new Set()); subs.get(key)!.add(f);
    if (!cache.has(key) && navigator.onLine) { queue.add(key); timer ??= setTimeout(() => void flush(), 30); }
    return () => { subs.get(key)?.delete(f); };
  }, [key]);
  if (!key) return null;
  return cache.has(key) ? cache.get(key) : undefined;
}

const resultInfo = (kind: Kind, label: string, r: NonNullable<ResultThumb>): PhotoInfo => ({ title: 'Latest cycle result', process: r.cycle_no ? `Cycle ${r.cycle_no} result` : 'Cycle result', at: r.taken_at,
  ...(kind === 'batch' ? { batch: label } : { details: [{ k: 'Chocolate', v: label }] }) });

/** a small square result photo with its cycle under it (list rows); nothing when there is none */
export function ResultPeek({ kind, id, label, still }: { kind: Kind; id: string | null | undefined; label: string; /** inside a tappable row: a plain picture (no button in a button) */ still?: boolean }) {
  const r = useResultThumb(kind, id);
  if (!r) return null;
  return <figure className="shrink-0 text-center">
    {still ? <img src={r.src} alt={`${label} result photo`} className="block h-12 w-12 rounded-lg object-cover" /> : <PhotoView src={r.src} full={r.full ?? undefined} alt={`${label} result photo${r.cycle_no ? ` cycle ${r.cycle_no}` : ''}`} gallery={[{ src: r.src, full: r.full ?? undefined, alt: `${label} result`, info: resultInfo(kind, label, r) }]} className="block h-12 w-12 rounded-lg" />}
    <figcaption className="text-[10px] leading-tight text-slate-600">Result{r.cycle_no ? ` C${r.cycle_no}` : ''}</figcaption></figure>;
}

/** a wider card: the latest result photo of the lot, with cycle and date (batch page, laser job) */
export function ResultFigure({ kind, id, label }: { kind: Kind; id: string | null | undefined; label: string }) {
  const r = useResultThumb(kind, id);
  if (!r) return null;
  return <figure className="ui-nest surface flex items-center gap-3 rounded-2xl p-2" aria-label="Latest cycle result photo">
    <PhotoView src={r.src} full={r.full ?? undefined} alt={`${label} result photo`} gallery={[{ src: r.src, full: r.full ?? undefined, alt: `${label} result`, info: resultInfo(kind, label, r) }]} className="block h-24 w-24 shrink-0 rounded-xl" />
    <figcaption className="min-w-0 text-sm"><b className="block">Latest cycle result{r.cycle_no ? ` · cycle ${r.cycle_no}` : ''}</b>
      <span className="text-xs text-slate-600">{new Date(r.taken_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' })} · tap to open</span></figcaption>
  </figure>;
}
