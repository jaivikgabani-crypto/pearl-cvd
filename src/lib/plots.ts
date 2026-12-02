'use client';
// Plotting (layout) photo previews per cycle (owner 02-12-2026): taken on this phone → shown from the phone, else a signed link from storage (online).
import { useEffect, useState } from 'react';
import { photoUrl } from './photos';
import { supabase } from './supabase';

const cache = new Map<string, string | null>();
export function usePlotUrls(cycleIds: (string | null | undefined)[]) {
  const ids = [...new Set(cycleIds.filter((x): x is string => !!x))].sort();
  const key = ids.join(',');
  const [urls, setUrls] = useState<Record<string, string>>(() => Object.fromEntries(ids.filter((i) => cache.get(i)).map((i) => [i, cache.get(i)!])));
  useEffect(() => {
    const want = key ? key.split(',') : []; const missing = want.filter((i) => !cache.has(i));
    if (!missing.length) { setUrls(Object.fromEntries(want.filter((i) => cache.get(i)).map((i) => [i, cache.get(i)!]))); return; }
    let stop = false;
    (async () => {
      if (navigator.onLine) {
        const { data } = await supabase().rpc('plot_photos', { p_cycles: missing });
        const rows = (data ?? []) as { cycle_id: string; id: string; path: string }[];
        const remote: { cycle_id: string; path: string }[] = [];
        for (const r of rows) { const local = await photoUrl(r.id); if (local) cache.set(r.cycle_id, local); else remote.push(r); }
        if (remote.length) {
          const { data: signed } = await supabase().storage.from('photos').createSignedUrls(remote.map((r) => r.path), 3600);
          for (const s of signed ?? []) { const r = remote.find((x) => x.path === s.path); if (r && s.signedUrl) cache.set(r.cycle_id, s.signedUrl); }
        }
        for (const i of missing) if (!cache.has(i)) cache.set(i, null);
      }
      if (!stop) setUrls(Object.fromEntries(want.filter((i) => cache.get(i)).map((i) => [i, cache.get(i)!])));
    })();
    return () => { stop = true; };
  }, [key]);
  return urls;
}
