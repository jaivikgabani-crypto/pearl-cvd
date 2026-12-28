'use client';
// The latest photo of a block or seed on its row (owner 24-12-2026). Tap: the full-size photo, with the photos of earlier cycles a swipe away.
import PhotoView from '@/components/PhotoView';
import { itemInfo } from '@/lib/photoInfo';
import { type Gallery, useThumb } from '@/lib/thumbs';

export default function PieceThumb({ kind, id, label, gallery }: { kind: 'seed' | 'block'; id: string | null | undefined; label: string; /** all its photos, newest first, once they are read */ gallery?: Gallery[] }) {
  const url = useThumb(kind, id);
  if (!url) return <span aria-label={url === null ? 'No photo' : undefined} className={`h-14 w-14 shrink-0 rounded-lg bg-slate-100 ${url === undefined && id ? 'animate-pulse' : ''}`} />;
  const g = gallery?.length ? gallery : null;
  const what = kind === 'seed' ? 'Seed' : 'Block';
  return <PhotoView src={url} info={itemInfo(what, label, g?.[0].caption ?? 'Latest photo', g?.[0].taken_at)} path={g?.[0].path} alt={`${label}${g ? ` · ${g[0].caption}` : ''}`} lazy fit="contain" className="block h-14 w-14 shrink-0 rounded-lg"
    gallery={g ? g.map((x) => ({ src: x.src, full: x.full, path: x.path, alt: `${label} · ${x.caption}`, info: itemInfo(what, label, x.caption, x.taken_at) })) : undefined} />;
}
