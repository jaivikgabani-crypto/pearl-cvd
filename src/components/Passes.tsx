'use client';
// Every laser and polish pass of a batch, a piece or a job (owner 24-12-2026, 0173): what came off in ct and mm, who, on which machine, how long,
// and why it went again. Each pass stays as it was entered.
import { useCallback, useEffect, useState } from 'react';
import { CardPill } from '@/components/LotCard';
import { memItem } from '@/lib/answer';
import { memGet } from '@/lib/db';
import { fmtHours } from '@/lib/floor';
import { ctOff, hoursOf, lossOf, mmOff, numbered, type Pass } from '@/lib/passes';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export type PassOf = 'batch' | 'block' | 'seed' | 'chocolate' | 'laser_job' | 'polish_job';
const when = (s: string) => new Date(s).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function PassRow({ p, title, lot }: { p: Pass; title: React.ReactNode; /** the ct is of the whole lot, the heights only of this piece */ lot?: boolean }) {
  const l = lossOf({ ...p, ...(lot ? { hb: null, ha: null } : {}) }); const h = hoursOf(p);
  return (
    <li className="py-3">
      <div className="flex items-start justify-between gap-3"><p className="min-w-0 font-semibold text-slate-900">{title}</p>
        <span className="shrink-0 text-right text-sm tabular-nums text-slate-600">{h != null ? fmtHours(h) : ''}{p.still ? ' so far' : ''}</span></div>
      <p className="text-sm text-slate-700">{[p.work, p.on?.length ? p.on.join(' + ') : null, p.by && `${p.by}${p.outside ? ' (outside)' : ''}`].filter(Boolean).join(' · ')}</p>
      <dl className="mt-1 grid grid-cols-2 gap-x-3 text-sm tabular-nums">
        <div><dt className="text-xs text-slate-600">Ct{lot ? ' of the lot' : ''}{p.pcs ? ` · ${p.pcs} pcs` : ''}</dt><dd className="font-semibold">{p.wi != null ? Number(p.wi).toFixed(2) : '—'} → {p.still ? 'out' : p.wo != null ? Number(p.wo).toFixed(2) : '—'}{l && <span className="block font-normal text-slate-700">−{ctOff(l)}</span>}</dd></div>
        <div><dt className="text-xs text-slate-600">Height mm{!lot && p.hn && p.hn > 1 ? ' · average' : ''}</dt><dd className="font-semibold">{p.hb != null ? `${Number(p.hb).toFixed(2)} → ${Number(p.ha).toFixed(2)}` : '—'}{p.hb != null && <span className="block font-normal text-slate-700">−{mmOff(lossOf({ dept: p.dept, wi: 1, wo: 1, hb: p.hb, ha: p.ha })!)}</span>}</dd></div>
      </dl>
      {(p.rework || p.held || p.still || (p.back && !p.seen)) && <p className="mt-1.5 flex flex-wrap gap-1.5">
        {p.rework && <CardPill tone="calm">Again: {p.rework.why}</CardPill>}{!!p.held && <CardPill tone="wait">{p.held} on hold</CardPill>}
        {p.still && <CardPill tone="calm">At {p.dept} now</CardPill>}{p.back && !p.seen && p.send && <CardPill tone="wait">Not accepted yet</CardPill>}</p>}
      {l?.warn && <p className="mt-2 rounded-xl bg-amber-50 p-2.5 text-sm text-amber-900" role="note"><b>Check it.</b> {l.warn}</p>}
      <p className="mt-1 text-xs text-slate-600">{when(p.out)} → {p.back ? when(p.back) : 'not back'}{p.no ? ` · ${p.no}` : ''}</p>
    </li>);
}

/** `but`: the job on this page, left out; `folded`: only the heading until it is tapped */
export default function Passes({ type, id, but, folded, title = 'Laser and polish passes' }: { type: PassOf; id: string; but?: string; folded?: boolean; title?: string }) {
  const { online } = useSession(); const key = `passes:${type}:${id}`; const [list, setList] = useState<Pass[] | null>(() => memGet<Pass[]>(key) ?? null); const [open, setOpen] = useState(!folded);
  const load = useCallback(async () => { const { data, error } = await supabase().rpc('lot_passes', { p_type: type, p_id: id }); if (!error && data) { setList(data as Pass[]); memItem(key, data); } }, [type, id, key]);
  useEffect(() => { if (!online || !id) return; const t = setTimeout(() => void load(), 0); return () => clearTimeout(t); }, [online, load]);
  const all = numbered(list ?? []).filter((p) => p.root !== but && p.id !== but); if (!all.length) return null;
  const one = type === 'block' || type === 'seed'; const again = all.filter((p) => p.rework).length; const odd = all.filter((p) => lossOf({ ...p, ...(one ? { hb: null, ha: null } : {}) })?.warn).length;
  return (
    <section className="rounded-2xl bg-white p-4 shadow-sm" aria-label={title}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 w-full items-center justify-between gap-3 text-left">
        <span><span className="block font-semibold">{title} ({all.length})</span><span className="block text-sm text-slate-600">{[again ? `${again} done again` : null, odd ? `${odd} to check` : null].filter(Boolean).join(' · ') || 'Ct and height of each pass'}</span></span>
        <span aria-hidden className="text-slate-500">{open ? '▴' : '▾'}</span></button>
      {open && <ol className="mt-1 divide-y divide-slate-100">{all.map((p) => <PassRow key={`${p.id}:${p.send ?? ''}:${p.still ? 1 : 0}`} p={p} title={p.label} lot={one} />)}</ol>}
    </section>);
}
