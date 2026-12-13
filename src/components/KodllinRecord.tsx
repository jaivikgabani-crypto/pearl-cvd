'use client';
// Every field Kodllin recorded for this piece / batch / machine (owner 04-12-2026: "each and every field … should be included").
// Shown folded under the page so the screen stays simple; opens on tap and reads the stored Kodllin record.
import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Loading } from '@/components/ui';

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
/** Kodllin keeps some lists packed as PHP serialized text (a:1:{i:0;a:12:{…}}) or as JSON inside s:N:"…"; unpack them for reading. */
function php(t: string): unknown {
  let i = 0;
  const read = (): unknown => {
    const c = t[i];
    if (c === 'N') { i += 2; return null; }
    if (c === 'b' || c === 'i' || c === 'd') { const e = t.indexOf(';', i); const v = t.slice(i + 2, e); i = e + 1; return c === 'b' ? v === '1' : Number(v); }
    if (c === 's') { const colon = t.indexOf(':', i + 2); const n = Number(t.slice(i + 2, colon)); const start = colon + 2;
      const bytes = new TextEncoder().encode(t.slice(start)); const v = new TextDecoder().decode(bytes.slice(0, n)); i = start + v.length + 2; return v; }
    if (c === 'a') { const colon = t.indexOf(':', i + 2); const n = Number(t.slice(i + 2, colon)); i = colon + 2; const o: Record<string, unknown> = {};
      for (let k = 0; k < n; k++) { const key = read(); o[String(key)] = read(); } i += 1;
      const ks = Object.keys(o); return ks.every((k, j) => k === String(j)) ? ks.map((k) => o[k]) : o; }
    throw new Error('bad');
  };
  return read();
}
function unpack(v: string): unknown {
  let t = v.trim();
  if (/^[as]:\d+:/.test(t)) { try { const r = php(t); if (typeof r !== 'string') return r; t = r.trim(); } catch { return v; } }
  if ((t.startsWith('[') && t.endsWith(']')) || (t.startsWith('{') && t.endsWith('}'))) { try { return JSON.parse(t); } catch { return t; } }
  return t;
}
const isObjList = (v: unknown): v is object[] => Array.isArray(v) && v.length > 0 && v.every((x) => x && typeof x === 'object');
const open = (v: unknown): unknown => (typeof v === 'string' && /^([as]:\d+:|\[\{|\{")/.test(v.trim()) ? unpack(v) : v);
const NOISE = /^(isInside|selected|hasSeed|color_id|stress_id|statusColor)$/;
/** One record: plain values as label/value rows (nested objects flattened as "a › b"); lists of records fold into their own group. */
function Fields({ obj, depth = 0 }: { obj: unknown; depth?: number }) {
  const rows: [string, string][] = []; const lists: [string, object[]][] = [];
  const walk = (o: unknown, pre: string, d: number) => {
    o = open(o);
    if (o === null || o === undefined || o === '' || SKIP.test(pre) || NOISE.test(pre.split('.').pop() ?? '')) return;
    if (isObjList(o)) { if (d > 0 || pre) lists.push([pre, o]); else lists.push(['Items', o]); return; }
    if (Array.isArray(o)) { if (o.length) rows.push([pre, o.join(', ')]); return; }
    if (typeof o === 'object') { if (d < 4) for (const [k, v] of Object.entries(o)) walk(v, pre ? `${pre}.${k}` : k, d + 1); return; }
    rows.push([pre, String(o)]);
  };
  walk(obj, '', 0);
  if (!rows.length && !lists.length) return <p className="text-sm text-slate-500">No details.</p>;
  return (
    <div className="space-y-2">
      {rows.length > 0 && <dl className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-3 gap-y-1 text-sm">{rows.map(([k, v], i) => (
        <div key={i} className="contents"><dt className="break-words text-slate-500">{label(k)}</dt><dd className="break-words">{v}</dd></div>))}</dl>}
      {lists.map(([k, items], i) => <Group key={i} title={label(k)} items={items} depth={depth + 1} />)}
    </div>);
}
function Group({ title, items, depth }: { title: string; items: object[]; depth: number }) {
  return (
    <details className="rounded-xl bg-slate-50 ring-1 ring-slate-200">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between px-3 text-sm font-semibold">{title}<span className="font-normal text-slate-500">{items.length}</span></summary>
      <ol className="space-y-2 px-3 pb-3">{items.map((x, j) => (
        <li key={j} className="rounded-lg bg-white p-2.5 ring-1 ring-slate-100"><p className="mb-1 text-xs font-semibold text-slate-500">#{j + 1}</p>{depth < 4 ? <Fields obj={x} depth={depth} /> : null}</li>))}</ol>
    </details>);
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
        {recs === null && <Loading text="Loading…" inline />}
        {recs?.length === 0 && <p className="text-sm text-slate-500">Nothing from Kodllin: this was made in the new app.</p>}
        {recs?.map((r, i) => {
          const d = open(unwrap(r.data));
          const list = isObjList(d);
          return (
            <section key={i}>
              <h3 className="mb-1.5 text-[15px] font-semibold text-slate-700">{TITLE[r.entity] ?? r.entity.replace(/^k:/, '')}{list ? ` (${(d as unknown[]).length})` : ''}</h3>
              {list ? <Group title="Show all" items={d as object[]} depth={1} /> : <Fields obj={d} />}
            </section>);
        })}
      </div>
    </details>);
}
