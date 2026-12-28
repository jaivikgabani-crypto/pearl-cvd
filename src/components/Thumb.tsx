'use client';
// Photo-first (owner 16-12-2026). Photos are shown whole, never cropped again, whatever their shape. Owner 19-12-2026: no black side
// bars: a strip photo takes its own width at a fixed height; grid cards are uniform squares (a "No photo" box when none).
// Tap = PhotoView (pinch / wheel zoom, swipe).
//  · PhotoStrip: the top strip of a detail page; nothing at all when the item has no photo
//  · PhotoPeek: a small 📷 button on a text row that has a photo (lists stay text-first)
//  · PhotoCard + ViewToggle / useListView: the [ List | Photos ] grid of /batches and /stock, remembered on this phone
import Link from 'next/link';
import { type ReactNode, useEffect, useState } from 'react';
import { Glyph } from '@/components/Icon';
import PhotoView from '@/components/PhotoView';
import RevealText from '@/components/RevealText';
import { itemInfo } from '@/lib/photoInfo';
import { coverOf, type ThumbKind, useThumb } from '@/lib/thumbs';

export interface StripPhoto { src: string; full?: string | null; caption: string; taken_at?: string | null }

export function PhotoStrip({ photos, label }: { photos: StripPhoto[] | undefined; label: string }) {
  if (photos === undefined) return <div aria-hidden className="h-44 w-64 max-w-full animate-pulse rounded-xl bg-slate-200" />;
  if (!photos.length) return null;
  const one = photos.length === 1;
  const gallery = photos.map((p) => ({ src: p.src, full: p.full ?? null, alt: `${label} · ${p.caption}`, info: itemInfo('Item', label, p.caption, p.taken_at) }));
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
  return <PhotoView src={url} alt={`${label} photo`} gallery={[{ src: url, alt: `${label} photo`, info: itemInfo('Item', label, 'Latest photo') }]}
    className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-500/10 text-lg" trigger={<span aria-hidden>📷</span>} />;
}

/** the cover of a batch on its card (owner 23-12-2026: the same photo as in Photos view), always 64 px wide in the same place:
 *  a photo, or an empty box of the same size, so nothing on the board moves sideways */
export function CoverSlot({ id, label, rev }: { id: string; label: string; rev?: string }) {
  const url = useThumb('batch', id, rev); const cover = url ? coverOf(id) : null; const alt = `${label}${cover ? ` · ${cover.words}` : ''}`;
  return <figure className="w-16 shrink-0 text-center">
    {url ? <PhotoView src={url} alt={alt} path={cover?.path} gallery={[{ src: url, alt, path: cover?.path, info: itemInfo('Batch', label, cover?.words ?? 'Photo') }]} lazy className="block h-16 w-16 rounded-xl" />
      : <span aria-hidden className={`flex h-16 w-16 items-center justify-center rounded-xl bg-slate-500/5 text-slate-400 ${url === undefined ? 'animate-pulse' : ''}`}>{url === null && <Glyph k="photos" />}</span>}
    <figcaption className="mt-0.5 text-[10px] leading-tight text-slate-600">{cover?.words ?? (url === null ? 'No photo' : '\u00a0')}</figcaption></figure>;
}

/** one card of the Photos grid (owner 19-12-2026): a square photo filling the card (object-cover), then the three cues that identify it
 *  (name, size, status). No photo yet: a same-size square "No photo" box, so every card in the grid is exactly the same size. */
export function PhotoCard({ kind, id, href, title, line, pill, label, rev }: { kind: ThumbKind; id: string; /** state of the batch: a change asks its cover again */ rev?: string; href: string; title: ReactNode; line: ReactNode; pill?: ReactNode; label: string }) {
  const url = useThumb(kind, id, rev); const cover = kind === 'batch' && url ? coverOf(id) : null; const alt = `${label} ${cover ? `· ${cover.words}` : 'photo'}`;
  return (
    <li className="surface flex h-full min-w-0 flex-col gap-1.5 p-2">
      {url ? <PhotoView src={url} alt={alt} path={cover?.path} gallery={[{ src: url, alt, path: cover?.path, info: itemInfo(kind === 'batch' ? 'Batch' : 'Item', label, cover?.words ?? 'Latest photo') }]} lazy className="block aspect-square h-auto w-full rounded-lg" />
        : <div aria-label={url === undefined ? undefined : 'No photo'} className={`flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-lg bg-slate-100 text-slate-500 ${url === undefined ? 'animate-pulse' : ''}`}>
            {url === null && <><svg viewBox="0 0 24 24" width="28" height="28" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 8h3l2-2.5h6L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg><span className="text-xs font-medium">No photo</span></>}
          </div>}
      <Link href={href} className="flex min-w-0 flex-1 flex-col px-0.5">
        <span className="flex min-w-0 text-[15px]">{title}</span>
        <span className="mt-0.5 block"><RevealText className="text-sm tabular-nums text-slate-700">{line}</RevealText></span>
        {pill && <span className="mt-auto flex flex-wrap gap-1 pt-1">{pill}</span>}
      </Link>
    </li>);
}

/** the photo grid: uniform square cards, two across on a phone (auto-rows-fr: every card the same height) */
export function PhotoGrid({ cards, extra }: { cards: ReactNode[]; extra?: ReactNode }) {
  return <ul className="grid auto-rows-fr grid-cols-2 gap-2 lg:grid-cols-4">{cards}{extra}</ul>;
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
          className={`h-9 rounded-lg px-3 text-sm font-semibold ${value === k ? 'ui-picked' : 'text-slate-700'}`}>{k === 'list' ? 'List' : 'Photos'}</button>))}
    </div>);
}
