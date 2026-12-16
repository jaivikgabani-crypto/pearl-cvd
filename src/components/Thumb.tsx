'use client';
// Photo-first (owner 16-12-2026). Photos are shown whole, never cropped again: each sits on a dark matte frame (bg-black/85 stays dark
// in both themes) with object-contain, whatever its shape (portrait, square, 4:3). Tap = PhotoView (pinch / wheel zoom, swipe).
//  · PhotoStrip: the top strip of a detail page; nothing at all when the item has no photo
//  · PhotoPeek: a small 📷 button on a text row that has a photo (lists stay text-first)
//  · PhotoCard + ViewToggle / useListView: the [ List | Photos ] grid of /batches and /stock, remembered on this phone
import Link from 'next/link';
import { type ReactNode, useEffect, useState } from 'react';
import PhotoView from '@/components/PhotoView';
import { type ThumbKind, useThumb } from '@/lib/thumbs';

export interface StripPhoto { src: string; full?: string | null; caption: string }

export function PhotoStrip({ photos, label }: { photos: StripPhoto[] | undefined; label: string }) {
  if (photos === undefined) return <div aria-hidden className="h-44 w-64 max-w-full animate-pulse rounded-xl bg-slate-200" />;
  if (!photos.length) return null;
  const one = photos.length === 1;
  const gallery = photos.map((p) => ({ src: p.src, full: p.full ?? null, alt: `${label} · ${p.caption}` }));
  return (
    <section aria-label={`Photos of ${label}`} className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:thin]">
      {photos.map((p, i) => (
        <figure key={`${p.src}-${i}`} className={`shrink-0 snap-start ${one ? 'w-full max-w-md' : 'w-64 max-w-[78vw]'}`}>
          <div className="flex h-44 items-center justify-center rounded-xl bg-black/85 p-1">
            <PhotoView src={p.src} full={p.full} alt={gallery[i].alt} gallery={gallery} startIndex={i} fit="contain" className="block h-full w-full rounded-lg" />
          </div>
          <figcaption className="mt-1 truncate px-1 text-xs font-medium text-slate-600">{p.caption}</figcaption>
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
export function PhotoCard({ kind, id, href, title, line, pill, label }: { kind: ThumbKind; id: string; href: string; title: ReactNode; line: ReactNode; pill?: ReactNode; label: string }) {
  const url = useThumb(kind, id);
  return (
    <li className="surface flex min-w-0 flex-col gap-1.5 p-2">
      {url ? <div className="aspect-[4/3] w-full rounded-lg bg-black/85 p-0.5">
          <PhotoView src={url} alt={`${label} photo`} gallery={[{ src: url, alt: `${label} photo` }]} fit="contain" lazy className="block h-full w-full rounded-md" /></div>
        : url === undefined ? <div aria-hidden className="aspect-[4/3] w-full animate-pulse rounded-lg bg-slate-200" /> : null}
      <Link href={href} className="block min-w-0 px-0.5">
        <span className="flex min-w-0 text-[15px]">{title}</span>
        <span className="mt-0.5 block truncate text-sm tabular-nums text-slate-700">{line}</span>
        {pill && <span className="mt-1 flex flex-wrap gap-1">{pill}</span>}
      </Link>
    </li>);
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
