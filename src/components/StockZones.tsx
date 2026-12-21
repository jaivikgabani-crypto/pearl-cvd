'use client';
// 4-zone physical custody (owner 19-12-2026, 0132 stock_zones): where every live piece and carat is right now, by who holds it.
// Closed by default so the /stock list keeps its plain layout (PR #96); a zone opens its sub-groups and a text-only list (carat + height first).
// Pieces in a handover nobody has accepted yet stay with the sender ("Sent · waiting for …", "Return · waiting for …").
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Loading } from '@/components/ui';
import { supabase } from '@/lib/supabase';

/** ch = chocolates in it (0138); pcs = single pieces, a chocolate's inner pieces included (owner 20-12-2026) */
interface Sub { sub: string; pcs: number; ct: number; ch?: number }
interface Zone { zone: number; name: string; pcs: number; ct: number; ch?: number; subs: Sub[] }
interface Item { sub: string; type: string; id: string; no: string; ct: number | null; height: number | null; note: string | null; pcs: number }
const HINT: Record<number, string> = { 1: 'Deenanath · available, hold box, final, reserved for laser, older chocolates (not boxed)', 2: 'Layout / loading, growing, post-cycle result & PE15 (last 14 days)',
  3: '14 laser machines', 4: '7 ghantis + acid boiling' };
const n2 = (v: number | null | undefined) => (v == null ? '—' : Number(v).toFixed(2));
const href = (x: Item) => (x.type === 'batch' ? `/batch?id=${x.id}` : `/piece?q=${encodeURIComponent(x.no)}`);
let memo: Zone[] | null = null;

export default function StockZones() {
  const [zones, setZones] = useState<Zone[] | null>(memo); const [open, setOpen] = useState<number | null>(null);
  const [sub, setSub] = useState<string | null>(null); const [items, setItems] = useState<Item[] | null>(null); const [err, setErr] = useState('');
  useEffect(() => { void supabase().rpc('stock_zones').then(({ data, error }) => { if (error) setErr(error.message); else { memo = (data as { zones: Zone[] }).zones; setZones(memo); } }); }, []);
  useEffect(() => {
    if (open == null) return;
    void supabase().rpc('stock_zones', { p_zone: open }).then(({ data, error }) => { if (error) setErr(error.message); else setItems((data as { items: Item[] }).items); });
  }, [open]);
  if (err) return <p className="text-sm text-red-700">Zones: {err}</p>;
  if (!zones) return <Loading text="Counting zones…" inline />;
  const z = zones.find((x) => x.zone === open);
  const list = (items ?? []).filter((x) => !sub || x.sub === sub);
  return (
    <section aria-label="Custody by zone" className="grid gap-2">
      <div className="grid grid-cols-2 gap-2">
        {zones.map((x) => (
          <button key={x.zone} onClick={() => { setItems(null); setSub(null); setOpen(open === x.zone ? null : x.zone); }} aria-pressed={open === x.zone}
            className={`press surface rounded-2xl p-3 text-left ${open === x.zone ? 'ring-2 ring-sky-500' : ''}`}>
            <span className="block text-sm font-semibold text-slate-700">{x.zone}. {x.name}</span>
            <span className="block text-lg font-semibold tabular-nums text-slate-900">{n2(x.ct)} ct</span>
            <span className="block text-xs text-slate-500">{x.ch ? `${x.ch} CH · ` : ''}{x.pcs.toLocaleString('en-IN')} pcs</span>
          </button>))}
      </div>
      {z && (
        <div className="surface grid gap-2 rounded-2xl p-3">
          <p className="text-xs text-slate-500">{HINT[z.zone]}</p>
          <div className="flex flex-wrap gap-2">
            {z.subs.map((s) => (
              <button key={s.sub} onClick={() => setSub(sub === s.sub ? null : s.sub)} aria-pressed={sub === s.sub}
                className={`rounded-full px-3 py-1 text-sm ${sub === s.sub ? 'bg-sky-100 font-semibold text-sky-900' : 'bg-slate-100 text-slate-700'}`}>
                {s.sub} · {s.ch ? `${s.ch} CH · ` : ''}{s.pcs.toLocaleString('en-IN')} pcs · {n2(s.ct)} ct</button>))}
          </div>
          {!items ? <Loading text="Loading pieces…" inline /> : (
            <ul className="divide-y divide-slate-100" aria-label={`${z.name} pieces`}>
              {list.slice(0, 200).map((x) => (
                <li key={`${x.sub}-${x.type}-${x.id}`}>
                  <Link href={href(x)} className="flex items-baseline justify-between gap-3 py-2">
                    <span className="min-w-0 text-sm text-slate-600">
                      <b className="tabular-nums text-slate-900">{n2(x.ct)}</b> ct{x.height != null && <> · H <b className="tabular-nums text-slate-900">{n2(x.height)}</b> mm</>}
                      {(x.type === 'batch' || x.type === 'chocolate') && <> · {x.type === 'chocolate' ? 'CH · ' : ''}{x.pcs} pcs</>}
                      <span className="block truncate text-xs text-slate-500">{x.no}{x.note ? ` · ${x.note}` : ''}{!sub ? ` · ${x.sub}` : ''}</span>
                    </span>
                    <span aria-hidden className="text-slate-400">›</span>
                  </Link>
                </li>))}
              {list.length > 200 && <li className="py-2 text-xs text-slate-500">Showing 200 of {list.length}. Pick a group above or search below.</li>}
              {!list.length && <li className="py-2 text-sm text-slate-500">Nothing here.</li>}
            </ul>)}
        </div>)}
    </section>);
}
