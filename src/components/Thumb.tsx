'use client';
// Image-first rows and headers (owner 16-12-2026): a 44 px photo on the left of each list row and an 88 px photo at the top-left of a
// detail header (tap = PhotoView with zoom + swipe through the others, "+N" when there are more). No photo yet (older items): a tinted
// type letter, never an empty grey box. S seed · B block · C chocolate · L layout (batch). Palette classes only (dark theme remaps them).
import PhotoView, { type GalleryPhoto } from '@/components/PhotoView';
import { type ThumbKind, useGallery, useThumb } from '@/lib/thumbs';

const BADGE: Record<ThumbKind, [string, string, string]> = {
  seed: ['S', 'bg-sky-500/15 text-sky-800', 'Seed'], block: ['B', 'bg-violet-500/15 text-violet-800', 'Block'],
  chocolate: ['C', 'bg-amber-400/20 text-amber-900', 'Chocolate'], batch: ['L', 'bg-emerald-500/15 text-emerald-800', 'Layout'],
};

export function TypeBadge({ kind, big = false }: { kind: ThumbKind; big?: boolean }) {
  const [l, cls, name] = BADGE[kind];
  return <span role="img" aria-label={`${name} · no photo yet`}
    className={`flex shrink-0 items-center justify-center font-bold ${cls} ${big ? 'h-22 w-22 rounded-2xl text-3xl' : 'h-11 w-11 rounded-xl text-base'}`}>{l}</span>;
}

/** 44 × 44 row photo (lazy). Decorative: the row's own text names the item, and the row itself is the link. */
export function RowThumb({ kind, id }: { kind: ThumbKind; id: string | null | undefined }) {
  const url = useThumb(kind, id);
  if (url === undefined) return <span aria-hidden className="h-11 w-11 shrink-0 animate-pulse rounded-xl bg-slate-200" />;
  if (!url) return <TypeBadge kind={kind} />;
  // eslint-disable-next-line @next/next/no-img-element -- signed photo link
  return <img src={url} alt="" aria-hidden loading="lazy" decoding="async" className="h-11 w-11 shrink-0 rounded-xl bg-slate-200 object-cover" />;
}

/** 88 × 88 header photo: the newest; tap opens the viewer on all of them. `photos` undefined = still loading. */
export function HeroThumb({ photos, kind, label }: { photos: GalleryPhoto[] | undefined; kind: ThumbKind; label: string }) {
  if (photos === undefined) return <span aria-hidden className="h-22 w-22 shrink-0 animate-pulse rounded-2xl bg-slate-200" />;
  if (!photos.length) return <TypeBadge kind={kind} big />;
  return (
    <span className="relative shrink-0">
      <PhotoView src={photos[0].src} full={photos[0].full} alt={photos[0].alt || `${label} photo`} gallery={photos} startIndex={0} className="block h-22 w-22 rounded-2xl" />
      {photos.length > 1 && <span aria-label={`${photos.length - 1} more photo${photos.length > 2 ? 's' : ''}`}
        className="pointer-events-none absolute bottom-1 right-1 rounded-full bg-slate-900 px-1.5 text-xs font-semibold leading-5 text-white">+{photos.length - 1}</span>}
    </span>);
}

/** HeroThumb that finds the item's photos itself (a page with early returns can still use it) */
export function EntityHero({ kind, id, label }: { kind: ThumbKind; id: string | null | undefined; label: string }) {
  const g = useGallery(kind, id);
  return <HeroThumb photos={g} kind={kind} label={label} />;
}
