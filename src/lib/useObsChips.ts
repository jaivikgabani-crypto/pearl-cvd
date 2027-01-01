'use client';
// The chips on this phone: the last list read (kept for offline), read again from the server when a screen that shows them opens.
import { useEffect, useSyncExternalStore } from 'react';
import { allChips, DEFAULT_CHIPS, type ObsChip, setChips } from './obsChips';
import { supabase } from './supabase';

const KEY = 'pearl-obs-chips';
const subs = new Set<() => void>();
const put = (rows: ObsChip[]) => { if (setChips(rows)) subs.forEach((f) => f()); };
let restored = false;
function restore() {
  if (restored || typeof window === 'undefined') return; restored = true;
  try { const s = localStorage.getItem(KEY); if (s) put(JSON.parse(s) as ObsChip[]); } catch { /* storage blocked */ }
}
/** false = not read (offline, or 0202 not applied): the list the phone has stays */
export async function refreshObsChips(): Promise<boolean> {
  restore();
  try {
    const { data, error } = await supabase().from('obs_chips').select('key, grp, label, tone, defect, sort_order, active, replaced_by');
    if (error || !data?.length) return false;
    put(data as ObsChip[]); try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* storage blocked */ }
    return true;
  } catch { return false; }
}
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export function useObsChips(): ObsChip[] {
  const list = useSyncExternalStore(subscribe, allChips, () => DEFAULT_CHIPS);
  useEffect(() => { void refreshObsChips(); }, []);
  return list;
}
