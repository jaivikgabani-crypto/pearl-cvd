'use client';
// Every field Kodllin recorded for this piece / batch / machine (owner 04-12-2026: "each and every field … should be included").
// Shown folded under the page so the screen stays simple; opens on tap and reads the stored Kodllin record.
import { useState } from 'react';
import { supabase } from '@/lib/supabase';

type Rec = { entity: string; data: unknown };
const TITLE: Record<string, string> = {
  'k:seeds': 'Seed record', 'k:seed-transactions:detail': 'Seed transactions', 'k:block': 'Block record', 'k:block-transactions:detail': 'Block transactions',
  'k:chocolate': 'Chocolate record', 'k:chocolate-details:detail': 'Chocolate details', 'k:chocolate-seeds:detail': 'Pieces in the chocolate',
  'k:chocolate-transactions:detail': 'Chocolate transactions', 'k:growing-batchs': 'Batch record', 'k:growing-batch-details:detail': 'Batch details',
  'k:completed_batch': 'Completed batch', 'k:machine': 'Machine record', 'k:machine-status-list': 'Machine status',
};
// internal Kodllin plumbing that means nothing on the floor
const SKIP = /(^|\.)(id|branch_id|branch|manager_id|manager_type|active_status|statusColor|status_id|deleted_at|created_by|updated_by|creator|updater|pivot|password|remember_token|email_verified_at|profile_image|user_company|user_role|user_type|title)$/i;
const label = (k: string) => k.replace(/\./g, ' › ').replace(/_/g, ' ').replace(/\b(no)\b/gi, 'No').replace(/^\w/, (c) => c.toUpperCase());

function unwrap(d: unknown): unknown {
  if (d && typeof d === 'object' && !Array.isArray(d) && 'data' in d && Object.keys(d).every((k) => ['status', 'msg', 'data', 'status2', 'total', 'message'].includes(k))) return unwrap((d as { data: unknown }).data);
  return d;
}
function flat(o: unknown, pre = '', out: [string, string][] = [], depth = 0): [string, string][] {
  if (o === null || o === undefined || o === '') return out;
  if (typeof o !== 'object') { if (!SKIP.test(pre)) out.push([pre, String(o)]); return out; }
  if (SKIP.test(pre) || depth > 3) return out;
  if (Array.isArray(o)) { if (o.every((x) => typeof x !== 'object')) { if (o.length) out.push([pre, o.join(', ')]); } else o.forEach((x, i) => flat(x, `${pre}.${i + 1}`, out, depth + 1)); return out; }
  for (const [k, v] of Object.entries(o)) flat(v, pre ? `${pre}.${k}` : k, out, depth + 1);
  return out;
}
function Fields({ obj }: { obj: unknown }) {
  const rows = flat(obj);
  if (!rows.length) return <p className="text-sm text-slate-500">No details.</p>;
  return <dl className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-3 gap-y-1 text-sm">{rows.map(([k, v], i) => (
    <div key={i} className="contents"><dt className="break-words text-slate-500">{label(k)}</dt><dd className="break-words">{v}</dd></div>))}</dl>;
}

export default function KodllinRecord({ type, id }: { type: 'seed' | 'block' | 'chocolate' | 'batch' | 'machine'; id: string }) {
  const [recs, setRecs] = useState<Rec[] | null | undefined>(undefined); const [err, setErr] = useState<string | null>(null);
  const load = async () => {
    if (recs !== undefined) return;
    setRecs(null);
    const { data, error } = await supabase().rpc('kodllin_record', { p_type: type, p_id: id });
    if (error) { setErr(navigator.onLine ? error.message : 'Needs internet.'); setRecs(undefined); return; }
    setRecs((data ?? []) as Rec[]);
  };
  return (
    <details className="rounded-2xl bg-white shadow-sm ring-1 ring-slate-900/5" onToggle={(e) => { if ((e.target as HTMLDetailsElement).open) void load(); }}>
      <summary className="flex min-h-14 cursor-pointer items-center justify-between px-4 font-semibold">Kodllin record (all fields)<span className="text-sm font-normal text-slate-500">from the old app</span></summary>
      <div className="space-y-4 px-4 pb-4">
        {err && <p className="text-sm text-red-600">{err}</p>}
        {recs === null && <p className="text-sm text-slate-500">Loading…</p>}
        {recs?.length === 0 && <p className="text-sm text-slate-500">Nothing from Kodllin: this was made in the new app.</p>}
        {recs?.map((r, i) => {
          const d = unwrap(r.data);
          const list = Array.isArray(d) && d.some((x) => x && typeof x === 'object');
          return (
            <section key={i}>
              <h3 className="mb-1.5 text-sm font-bold uppercase tracking-wide text-slate-600">{TITLE[r.entity] ?? r.entity.replace(/^k:/, '')}{list ? ` (${(d as unknown[]).length})` : ''}</h3>
              {list ? <ol className="space-y-2">{(d as unknown[]).map((x, j) => (
                <li key={j} className="rounded-xl bg-slate-50 p-3"><p className="mb-1 text-xs font-semibold text-slate-500">#{j + 1}</p><Fields obj={x} /></li>))}</ol>
                : <Fields obj={d} />}
            </section>);
        })}
      </div>
    </details>);
}
