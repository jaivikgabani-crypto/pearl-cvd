'use client';
// One moly slot (owner 09-12-2026): pick the type and size first (biggest first), then the moly by its number.
import { useMemo, useState } from 'react';
import { bySize, isFlat, isGroove, type Moly, molyName, serial, sizeOf } from '@/lib/moly';

type Kind = 'flat' | 'groove' | 'all';

export default function MolyPicker({ label, hint, prefer, molies, value, onChange, open, setOpen }: {
  label: string; hint: string; prefer: Kind; molies: Moly[]; value: Moly | null; onChange: (m: Moly | null) => void; open: boolean; setOpen: (v: boolean) => void;
}) {
  const [kind, setKind] = useState<Kind>(prefer); const [size, setSize] = useState<string | null>(null); const [q, setQ] = useState('');
  const ofKind = useMemo(() => molies.filter((m) => kind === 'all' || (kind === 'flat' ? isFlat(m) : isGroove(m))).sort(bySize), [molies, kind]);
  const sizes = useMemo(() => { const s = new Map<string, number>(); for (const m of ofKind) s.set(sizeOf(m), (s.get(sizeOf(m)) ?? 0) + 1); return [...s.entries()]; }, [ofKind]);
  const t = q.trim().toLowerCase().replace(/^#/, '');
  const found = t ? molies.filter((m) => `${molyName(m)} ${m.moly_no}`.toLowerCase().includes(t) || serial(m) === t).sort(bySize).slice(0, 30) : null;
  const pick = (m: Moly) => { setOpen(false); setQ(''); setSize(null); onChange(m); };   // onChange last: it may open the next slot
  const chip = (on: boolean) => `press flex min-h-10 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold ${on ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-800'}`;

  return (
    <div className="rounded-xl ring-1 ring-slate-200" role="group" aria-label={label}>
      <div className="flex items-center gap-3 p-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label} <span className="font-normal normal-case tracking-normal">· {hint}</span></p>
          {value ? <><p className="font-semibold leading-snug">{molyName(value)}</p><p className="break-all font-mono text-[11px] text-slate-400">{value.moly_no}</p></>
            : <p className="text-sm text-slate-500">Not chosen</p>}
        </div>
        {value && !open && <button type="button" onClick={() => onChange(null)} aria-label={`Remove ${label.toLowerCase()}`} className="flex h-10 w-10 items-center justify-center rounded-full text-lg text-slate-500">×</button>}
        <button type="button" onClick={() => setOpen(!open)} className={`h-10 shrink-0 rounded-full px-4 text-sm font-semibold ${open ? 'bg-slate-100 text-slate-700' : value ? 'bg-slate-100 text-slate-800' : 'bg-violet-600 text-white'}`}>
          {open ? 'Close' : value ? 'Change' : 'Choose'}</button>
      </div>
      {open && (
        <div className="space-y-2 border-t border-slate-100 p-3">
          <input value={q} onChange={(e) => setQ(e.target.value)} type="search" inputMode="search" aria-label={`Search ${label.toLowerCase()}`}
            placeholder="Search size or number, e.g. 80 or #3" className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3" />
          {found ? (found.length ? <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-xl ring-1 ring-slate-200">{found.map((m) => (
              <li key={m.id}><button type="button" onClick={() => pick(m)} className="min-h-12 w-full px-3 py-2 text-left"><span className="block font-medium">{molyName(m)}</span><span className="block font-mono text-[11px] text-slate-400">{m.moly_no}</span></button></li>))}</ul>
            : <p className="text-sm text-slate-500">No free moly matches “{q}”.</p>) : (<>
            <div className="flex gap-1.5" role="group" aria-label="Type">
              {(['flat', 'groove', 'all'] as Kind[]).map((k) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); setSize(null); }} className={chip(kind === k)}>{k === 'flat' ? 'Flat' : k === 'groove' ? 'Groove' : 'All types'}</button>)}
            </div>
            {sizes.length ? <div className="flex flex-wrap gap-1.5" role="group" aria-label="Size">
              {sizes.map(([s, n]) => <button key={s} type="button" aria-pressed={size === s} onClick={() => setSize(size === s ? null : s)} className={chip(size === s)}>{s}<span className="text-xs font-normal opacity-70">{n} free</span></button>)}
            </div> : <p className="text-sm text-slate-500">No free {kind === 'all' ? '' : kind} moly.</p>}
            {size && <div className="flex flex-wrap gap-1.5" role="group" aria-label="Number">
              {(() => { const list = ofKind.filter((m) => sizeOf(m) === size); const twice = new Set(list.map(serial).filter((x, i, a) => a.indexOf(x) !== i));
                return list.map((m) => (
                  <button key={m.id} type="button" onClick={() => pick(m)} aria-label={molyName(m)} title={m.moly_no}
                    className="press flex min-h-12 min-w-14 flex-col items-center justify-center rounded-xl bg-violet-50 px-3 font-bold text-violet-900 ring-1 ring-inset ring-violet-200">
                    #{serial(m) ?? '?'}{twice.has(serial(m)) && <span className="font-mono text-[10px] font-normal text-violet-700">{m.moly_no}</span>}</button>)); })()}
            </div>}
          </>)}
        </div>)}
    </div>);
}
