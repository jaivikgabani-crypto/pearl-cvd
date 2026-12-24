'use client';
// Photos of a work log: small squares, tap = full screen with zoom. Signed links, fetched once per set.
import { useEffect, useState } from 'react';
import PhotoView from '@/components/PhotoView';
import { photoLinks } from '@/lib/photos';

export default function LogPhotos({ paths, alt, max = 6 }: { paths: string[]; alt: string; max?: number }) {
  const [links, setLinks] = useState<Record<string, string>>({}); const key = paths.join('|');
  useEffect(() => { let on = true; if (key) void photoLinks(key.split('|')).then((l) => { if (on) setLinks(l); }).catch(() => { /* offline: no photo */ }); return () => { on = false; }; }, [key]);
  const got = paths.map((p) => links[p]).filter(Boolean); if (!got.length) return null;
  const gallery = got.map((src) => ({ src, full: null, alt }));
  return <div className="mt-1 flex flex-wrap gap-2">{got.slice(0, max).map((src, i) => <PhotoView key={src} src={src} alt={alt} gallery={gallery} startIndex={i} className="h-14 w-14" />)}</div>;
}
