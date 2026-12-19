'use client';
// Photo-first (owner 16-12-2026). Photos are shown whole, never cropped again, whatever their shape. Owner 19-12-2026: no black side
// bars: a strip photo takes its own width at a fixed height; grid tiles are a uniform 4:3 on the light/dark palette surface.
// Tap = PhotoView (pinch / wheel zoom, swipe).
//  · PhotoStrip: the top strip of a detail page; nothing at all when the item has no photo
//  · PhotoPeek: a small 📷 button on a text row that has a photo (lists stay text-first)
//  · PhotoCard + ViewToggle / useListView: the [ List | Photos ] grid of /batches and /stock, remembered on this phone
import Link from 'next/link';
import { type ReactNode, useEffect, useState } from 'react';
import PhotoView from '@/components/PhotoView';
import RevealText from '@/components/RevealText';
import { type ThumbKind, useNoPhotoCount, useThumb } from '@/lib/thumbs';

export interface StripPhoto { src: string; full?: string | null; caption: string }

export function PhotoStrip({ photos, label }: { photos: StripPhoto[] | undefined; label: string }) {
  if (photos === undefined) return <div aria-hidden className="h-44 w-64 max-w-full animate-pulse rounded-xl bg-slate-200" />;
  if (!photos.length) return null;
  const one = photos.length === 1;
  const gallery = photos.map((p) => ({ src: p.src, full: p.full ?? null, alt: `${label} · ${p.caption}` }));
  return (
    <section aria-label={`Photos of ${label}`} className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:thin]">
      {photos.map((p, i) => (
        <figure key={`${p.src}-${i}`} className={`shrink-0 snap-start ${one ? 'max-w-full' : 'max-w-[78vw]'}`}>
          <PhotoView src={p.src} full={p.full} alt={gallery[i].alt} gallery={gallery} startIndex={i} fit="natural"
            className="block h-44 w-auto max-w-full rounded-xl bg-slate-100 sm:h-52" />
          <figcaption className="mt-1 max-w-full truncate px-1 text-xs font-medium text-slate-600">{p.caption}</figcaption>
        </figure>))}
    </section>);
}

/** 📷 on a list row that has a photo: opens it in place, the list stays where it is. Nothing (same width kept) when there is none. */
export function PhotoPeek({ kind, id, label }: { kind: ThumbKind; id: string | null | undefined; label: string }) {
  const url = useThumb(kind, id);
  if (!url) return <span aria-hidden className="w-11 shrink-0" />;
  return <PhotoView src={url} alt={`${label} photo`} gallery={[{ src: url, alt: `${label} photo` }]}
    className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-500/10 text-lg" trigger={<span aria-hidden>📷</span>} />;
}

/** one card of the Photos grid: a 4:3 framed photo, then the three cues that identify it (name, size, status). No photo: text only. */
export function PhotoCard({ kind, id, href, title, line, pill, label, only }: { kind: ThumbKind; id: string; href: string; title: ReactNode; line: ReactNode; pill?: ReactNode; label: string; only?: 'photo' | 'none' }) {
  const url = useThumb(kind, id);
  // owner 19-12-2026: an item without a photo leaves the grid (blank tiles broke its symmetry) for the "No photo yet" list below
  const none = url === null && typeof navigator !== 'undefined' && navigator.onLine;
  if (only === 'none') return none ? (
    <li><Link href={href} className="flex min-w-0 items-center gap-2 px-3 py-2">
      <span className="flex min-w-0 shrink text-[15px]">{title}</span>
      <span className="min-w-0 flex-1 truncate text-sm tabular-nums text-slate-700">{line}</span>
      {pill && <span className="flex shrink-0 gap-1">{pill}</span>}
    </Link></li>) : null;
  if (only === 'photo' && none) return null;
  return (
    <li className="surface flex min-w-0 flex-col gap-1.5 p-2">
      {url ? <div className="aspect-[4/3] w-full rounded-lg bg-slate-100 p-0.5">
          <PhotoView src={url} alt={`${label} photo`} gallery={[{ src: url, alt: `${label} photo` }]} fit="contain" lazy className="block h-full w-full rounded-md" /></div>
        : <div aria-hidden className={`aspect-[4/3] w-full rounded-lg bg-slate-200 ${url === undefined ? 'animate-pulse' : ''}`} />}
      <Link href={href} className="block min-w-0 px-0.5">
        <span className="flex min-w-0 text-[15px]">{title}</span>
        <span className="mt-0.5 block"><RevealText className="text-sm tabular-nums text-slate-700">{line}</RevealText></span>
        {pill && <span className="mt-1 flex flex-wrap gap-1">{pill}</span>}
      </Link>
    </li>);
}

/** the photo grid: uniform 4:3 tiles, then the items without a photo in one compact list "No photo yet (N)" (owner 19-12-2026) */
export function PhotoGrid({ kind, ids, card, extra }: { kind: ThumbKind; ids: string[]; card: (only: 'photo' | 'none') => ReactNode[]; extra?: ReactNode }) {
  const n = useNoPhotoCount(kind, ids);
  return (<>
    <ul className="grid grid-cols-2 gap-2 lg:grid-cols-4">{card('photo')}{extra}</ul>
    <section aria-label="No photo yet" className={n ? 'mt-3' : 'hidden'}>
      <h3 className="mb-1 px-1 text-sm font-semibold text-slate-600">No photo yet ({n})</h3>
      <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-900/5">{card('none')}</ul>
    </section>
  </>);
}

export type ListView = 'list' | 'photos';
const VK = 'pearl-view:';
/** List or Photos, remembered on this phone (localStorage) per screen */
export function useListView(key: string): [ListView, (v: ListView) => void] {
  const [v, setV] = useState<ListView>(() => { try { return localStorage.getItem(VK + key) === 'photos' ? 'photos' : 'list'; } catch { return 'list'; } });
  useEffect(() => { try { localStorage.setItem(VK + key, v); } catch { /* storage blocked */ } }, [key, v]);
  return [v, setV];
}

export function ViewToggle({ value, onChange }: { value: ListView; onChange: (v: ListView) => void }) {
  return (
    <div role="group" aria-label="View" className="inline-flex shrink-0 rounded-xl bg-slate-500/10 p-1">
      {(['list', 'photos'] as const).map((k) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}
          className={`h-9 rounded-lg px-3 text-sm font-semibold ${value === k ? 'bg-slate-800 text-white shadow-sm' : 'text-slate-700'}`}>{k === 'list' ? 'List' : 'Photos'}</button>))}
    </div>);
}
