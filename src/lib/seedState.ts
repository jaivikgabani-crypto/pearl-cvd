'use client';
// Seed badge (owner 19-12-2026, PR #3): id → seed still attached (true) / removed (false), from the server (seed_state, 0131).
// Blocks: has a seed, not separated, not a cut child (the Laser receive rule); chocolates: attached. Kept in memory per page.
import { useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';

const mem = new Map<string, boolean>();
export function useSeedState(ids: (string | null | undefined)[]): Map<string, boolean> {
  const key = useMemo(() => [...new Set(ids.filter((x): x is string => !!x))].sort().join(','), [ids]);
  const [, setTick] = useState(0);
  useEffect(() => {
    const want = key ? key.split(',').filter((x) => !mem.has(x)) : [];
    if (!want.length || !navigator.onLine) return; let live = true;
    void supabase().rpc('seed_state', { p_ids: want }).then(({ data }) => {
      if (!data || typeof data !== 'object') return;
      for (const [k, v] of Object.entries(data as Record<string, boolean>)) mem.set(k, !!v);
      if (live) setTick((t) => t + 1);
    });
    return () => { live = false; };
  }, [key]);
  return mem;
}
