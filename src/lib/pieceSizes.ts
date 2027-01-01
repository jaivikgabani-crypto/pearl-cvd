'use client';
// L / W of the pieces of a job, for the ghanti picker (G03 takes 20×20 only, G01 no 20×20). The job itself does not carry them. Guidance only:
// no connection or no size known = no warning, as before.
import { useEffect, useState } from 'react';
import { type SizeKey, sizeKey } from '@/lib/peCode';
import { supabase } from '@/lib/supabase';

type Ref = { type: 'seed' | 'block'; piece_id: string | null };
export function useSizes(pieces: Ref[]): (SizeKey | null)[] {
  const key = pieces.filter((p) => p.piece_id).map((p) => `${p.type}:${p.piece_id}`).sort().join(',');
  const [got, setGot] = useState<{ key: string; sizes: (SizeKey | null)[] }>({ key: '', sizes: [] });
  useEffect(() => {
    if (!key || !navigator.onLine) return; let live = true;
    const ids = (t: string) => key.split(',').filter((k) => k.startsWith(`${t}:`)).map((k) => k.slice(t.length + 1));
    void Promise.all((['block', 'seed'] as const).map(async (t) => (ids(t).length ? (await supabase().from(`${t}s`).select('length, width').in('id', ids(t))).data ?? [] : [])))
      .then((r) => { if (live) setGot({ key, sizes: r.flat().map((x) => sizeKey(x.length, x.width)) }); }).catch(() => { /* guidance only */ });
    return () => { live = false; };
  }, [key]);
  return got.key === key ? got.sizes : [];
}
