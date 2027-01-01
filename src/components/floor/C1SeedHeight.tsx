'use client';
// "C1 seed height" on the Result form: shown only when it is known for sure (src/lib/c1Seed.ts), else nothing at all.
import { useEffect, useState } from 'react';
import { type C1Seed, c1FromRunning, c1FromStory, c1Text } from '@/lib/c1Seed';
import { memGet, memSet } from '@/lib/db';
import type { Machine } from '@/lib/floor';
import { supabase } from '@/lib/supabase';

export function useC1Seed(m: Machine): C1Seed | null {
  const b = m.batch; const first = m.cycle?.cycle_no === 1;
  const blocks = (b?.cells ?? []).filter((c) => c.piece_type === 'block') ?? []; const ids = blocks.map((c) => c.piece_id).filter(Boolean).join(',');
  const key = b && !first ? `c1seed:${b.id}:${ids}` : '';
  const [later, setLater] = useState<C1Seed | null>(() => (key ? memGet<C1Seed>(key) ?? null : null));
  useEffect(() => {
    if (!key || !b || !navigator.onLine) return; let live = true;
    void (async () => {
      const { data } = await supabase().rpc('batch_timeline', { p_batch: b.id });
      const c1 = c1FromStory((data as { cycles?: Parameters<typeof c1FromStory>[0] } | null)?.cycles ?? []);
      let h = c1?.h ?? null;
      // a block made before cycle 1 was grown elsewhere: that cycle 1 did not start from its seed
      if (c1 && blocks.length) {
        if (ids.split(',').filter(Boolean).length < blocks.length) h = null;
        else { const { data: old, error } = await supabase().from('blocks').select('id').in('id', ids.split(',')).lt('created_at', c1.start).limit(1); if (error || !old || old.length) h = null; }
      }
      if (live) { setLater(h); if (h) memSet(key, h); }
    })();
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- the key carries the batch and its blocks
  if (!b || !m.cycle) return null;
  return first ? c1FromRunning(b.cells ?? [], m.cycle.start_heights) : later;
}

export default function C1SeedHeight({ h }: { h: C1Seed | null }) {
  if (!h) return null;
  return <p className="rounded-xl bg-slate-500/10 px-3 py-2 text-slate-900 ring-1 ring-inset ring-slate-500/25" aria-label="C1 seed height">
    <span className="block text-xs font-semibold uppercase tracking-wide">C1 seed height</span><b className="text-xl tabular-nums">{c1Text(h)}</b></p>;
}
