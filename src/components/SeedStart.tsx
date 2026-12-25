'use client';
// "Seed start (C1): 0.70 mm · 700 µm" (owner 25-12-2026): the mother seed's own height, so the laser knows what is under the growth.
import { useEffect, useState } from 'react';
import { type SeedStart, seedStartText } from '@/lib/seedHeight';
import { supabase } from '@/lib/supabase';

const known = new Map<string, SeedStart | null>();   // asked once per page load; null = the server says no cycle 1 is linked
/** by chocolate, block or batch id; undefined = not known yet (loading, offline) */
export function useSeedStarts(ids: (string | null | undefined)[]): Record<string, SeedStart | null | undefined> {
  const [, draw] = useState(0); const all = [...new Set(ids.filter((x): x is string => !!x))]; const ask = all.filter((x) => !known.has(x)).sort().slice(0, 300).join(',');
  useEffect(() => {
    if (!ask || !navigator.onLine) return; let live = true; const want = ask.split(',');
    void supabase().rpc('seed_starts', { p_ids: want }).then(({ data, error }) => { if (error) return; const got = (data ?? {}) as Record<string, SeedStart>; want.forEach((x) => known.set(x, got[x] ?? null)); if (live) draw((n) => n + 1); });
    return () => { live = false; };
  }, [ask]);
  return Object.fromEntries(all.map((x) => [x, known.get(x)]));
}
export const SeedStartLine = ({ s, className = '' }: { s: SeedStart | null | undefined; className?: string }) => (s === undefined ? null
  : <p className={`text-sm text-slate-600 ${className}`}>Seed start (C1): <b className="tabular-nums text-slate-900">{seedStartText(s)}</b>{s?.batches ? <span className="text-slate-500"> · average of {s.batches} batches</span> : null}{s?.sheet ? <span className="text-slate-500"> · from the paper sheet</span> : null}</p>);
/** one lot, asked by its id */
export default function SeedStartOf({ id, className }: { id: string | null | undefined; className?: string }) { const s = useSeedStarts([id]); return <SeedStartLine s={id ? s[id] : undefined} className={className} />; }
