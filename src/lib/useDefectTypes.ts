'use client';
// The defect types on this phone (0208): the last list read (kept for offline), read again when a screen that shows them opens.
// The list itself lives in runInsight's ISSUES, so every screen and remark reads the same names.
import { useEffect, useSyncExternalStore } from 'react';
import { type DefectRow, ISSUES, setDefectTypes } from './runInsight';
import { supabase } from './supabase';

const KEY = 'pearl-defect-types';
const subs = new Set<() => void>();
let version = 0;
const put = (rows: DefectRow[]) => { if (setDefectTypes(rows)) { version++; subs.forEach((f) => f()); } };
let restored = false;
function restore() {
  if (restored || typeof window === 'undefined') return; restored = true;
  try { const s = localStorage.getItem(KEY); if (s) put(JSON.parse(s) as DefectRow[]); } catch { /* storage blocked */ }
}
/** false = not read (offline, or 0208 not applied): the list the phone has stays */
export async function refreshDefectTypes(): Promise<boolean> {
  restore();
  try {
    const { data, error } = await supabase().from('defect_types').select('key, family, label, serious, sort_order, active, replaced_by');
    if (error || !data?.length) return false;
    put(data as DefectRow[]); try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* storage blocked */ }
    return true;
  } catch { return false; }
}
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
/** the list, and a number that changes with it (for memos) */
export function useDefectTypes(): { list: typeof ISSUES; version: number } {
  const v = useSyncExternalStore(subscribe, () => version, () => 0);
  useEffect(() => { void refreshDefectTypes(); }, []);
  return { list: ISSUES, version: v };
}
