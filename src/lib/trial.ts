'use client';
// Trial batches (owner 19-12-2026, PR #3): ids of batches made with "Trial run" ticked (TR in their code). Read once per page, kept in memory.
import { useEffect, useState } from 'react';
import { supabase } from './supabase';

let mem: Set<string> | null = null;
export function useTrialIds(): Set<string> {
  const [ids, setIds] = useState<Set<string>>(() => mem ?? new Set());
  useEffect(() => {
    if (!navigator.onLine) return; let live = true;
    void supabase().rpc('trial_batch_ids').then(({ data }) => { if (!live || !Array.isArray(data)) return; mem = new Set(data as string[]); setIds(mem); });
    return () => { live = false; };
  }, []);
  return ids;
}
