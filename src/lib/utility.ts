'use client';
// Utilities readings on the phone: last server snapshot (cached offline) + not-yet-synced readings applied on top.
import { poll, sharedRefresh } from './shared';
import { useCallback, useEffect, useState } from 'react';
import { kvGet, kvSet, type OutboxItem } from './db';
import { pendingItems, subscribe } from './outbox';
import { supabase } from './supabase';

export type FieldType = 'number' | 'pair' | 'yesno' | 'text' | 'select';
export interface UField { key: string; label: string; unit?: string; type: FieldType; options?: string[]; main?: boolean }
export interface ULast { unit_id: string | null; taken_at: string; vals: Record<string, string | number>; by: string | null; pending?: boolean }
export interface UForm { id: string; code: string; name: string; icon: string | null; fields: UField[]; unit_label: string | null; every_hours: number;
  units: { id: string; name: string }[]; last: ULast[] }
export interface Utility { server_time: string; forms: UForm[] }

export function projectUtility(base: Utility, items: OutboxItem[]): Utility {
  const u: Utility = structuredClone(base);
  for (const it of items) {
    if (it.kind !== 'utility.add') continue;
    const p = it.payload as { form_id: string; unit_id?: string | null; taken_at: string; vals: Record<string, string> };
    const f = u.forms.find((x) => x.id === p.form_id); if (!f) continue;
    const unit = p.unit_id ?? null; const cur = f.last.find((l) => l.unit_id === unit);
    const row: ULast = { unit_id: unit, taken_at: p.taken_at, vals: p.vals, by: null, pending: true };
    if (!cur) f.last.push(row); else if (cur.taken_at <= p.taken_at) Object.assign(cur, row);
  }
  return u;
}

export const refreshUtility = sharedRefresh(async () => {
  if (!navigator.onLine) return false;
  const { data, error } = await supabase().rpc('utility_snapshot');
  if (!error && data) { await kvSet('utility', data); listeners.forEach((f) => f()); }
  return !error;
});
const listeners = new Set<() => void>(); let shown: Utility | null = null;

export function useUtility() {
  const [util, setUtil] = useState<Utility | null>(() => shown);   // the last one at once (owner 23-12-2026)
  const recompute = useCallback(async () => {
    const [base, items] = await Promise.all([kvGet<Utility>('utility'), pendingItems()]);
    if (base) setUtil(shown = projectUtility(base, items));
  }, []);
  useEffect(() => {
    void recompute(); void refreshUtility();
    // after anything syncs, fetch the server's latest (so the last readings include what was just sent)
    let t2: ReturnType<typeof setTimeout> | undefined;
    const un = subscribe(() => { void recompute(); clearTimeout(t2); t2 = setTimeout(() => { void refreshUtility(); }, 1500); }); listeners.add(recompute);
    const stop = poll(() => { void refreshUtility(); }, 120_000);
    return () => { un(); listeners.delete(recompute); stop(); clearTimeout(t2); };
  }, [recompute]);
  return util;
}

/** Hours since the last reading of this form/unit; null = never. Due when older than every_hours (0 = never due). */
export function ageHours(last: ULast | undefined, now = Date.now()) { return last ? (now - new Date(last.taken_at).getTime()) / 3_600_000 : null; }
export function isDue(f: UForm, last: ULast | undefined, now = Date.now()) {
  if (!f.every_hours) return false; const a = ageHours(last, now); return a == null || a > Number(f.every_hours);
}
export const fmtVal = (f: UField, v: unknown) => (v == null || v === '' ? '—' : `${v}${f.unit && f.type === 'number' ? ` ${f.unit}` : ''}`);
