'use client';
// Moly register (0172, owner 24-12-2026): every moly by Ø, how many cycles and hours it has done, and where it is. A moly marked in use that no batch
// has can be given back, a worn one taken out of use: Admin only, with PIN and reason.
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { FixMolies } from '@/components/AdminFix';
import { PeCode } from '@/components/PeCode';
import { Empty, Loading, Pill } from '@/components/ui';
import { useReload } from '@/lib/answer';
import { diameter, type Moly, molyName } from '@/lib/moly';
import { batchCode } from '@/lib/peCode';
import { MOLY_STATES, molyGroups, type MolyRow, type MolyState, molyState } from '@/lib/stockTower';
import { supabase } from '@/lib/supabase';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' });
const named = (m: MolyRow) => molyName(m as unknown as Moly);
/** the molies a search finds: by name, number, batch, run or machine */
export function molyFind(list: MolyRow[], q: string): MolyRow[] {
  const t = q.trim().toLowerCase().replace(/^#/, '');
  return list.filter((m) => !t || `${named(m)} ${m.moly_no} ${m.batch_no ?? ''} ${m.run ? batchCode(m.machine, m.run) : ''} ${m.machine ?? ''} ${m.run ?? ''}`.toLowerCase().includes(t));
}

export default function MolyRegister({ q, online, admin, onChange }: { q: string; online: boolean; admin: boolean; onChange: () => void }) {
  const { data, err, reload } = useReload<MolyRow[]>(online ? 'moly_register' : null, () => supabase().rpc('moly_register'));
  const [state, setState] = useState<MolyState | ''>(''); const [open, setOpen] = useState<Set<number>>(new Set()); const [more, setMore] = useState<string | null>(null);
  const [fix, setFix] = useState<{ rows: MolyRow[]; to: 'available' | 'scrapped' } | null>(null);
  const t = q.trim();
  const found = useMemo(() => molyFind(data ?? [], q), [data, q]);
  const list = useMemo(() => found.filter((m) => !state || molyState(m) === state), [found, state]); const groups = useMemo(() => molyGroups(list, (m) => diameter(m as unknown as Moly)), [list]);
  if (!data) return err ? <p role="alert" className="text-sm text-red-700">Could not load the molies. Check the internet and try again.</p> : <Loading text="Loading the molies…" />;
  const marked = found.filter((m) => molyState(m) === 'marked'); const all = !!t || !!state;
  return (
    <section aria-label="Moly register" className="space-y-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Where the molies are">{MOLY_STATES.map(([s, label]) => { const c = found.filter((m) => molyState(m) === s).length; const on = state === s;
        return <button key={s} type="button" aria-pressed={on} onClick={() => setState(on ? '' : s)} className={`press min-h-11 rounded-full px-3.5 text-sm font-semibold ${on ? 'ui-picked' : s === 'marked' && c ? 'bg-white text-amber-800 ring-1 ring-inset ring-amber-400' : 'bg-white text-slate-700 ring-1 ring-inset ring-slate-300'}`}>{label} <span className="tabular-nums opacity-80">{c}</span></button>; })}</div>
      {marked.length > 0 && (!state || state === 'marked') && <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-amber-400/15 p-3 text-sm text-amber-900"><p className="min-w-0 flex-1 basis-56"><b>{marked.length} marked in use, but on no batch.</b> They can be picked at Start cycle; giving them back makes the register true.</p>
        {admin && <button type="button" onClick={() => setFix({ rows: marked, to: 'available' })} className="press min-h-11 rounded-xl btn-liquid px-4 font-semibold">Give back {marked.length === 1 ? 'it' : `all ${marked.length}`}</button>}</div>}
      {groups.map((g) => { const shown = all || open.has(g.d); return (
        <div key={g.d} className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-900/5">
          <button type="button" aria-expanded={shown} onClick={() => setOpen((s) => { const x = new Set(s); if (x.has(g.d)) x.delete(g.d); else x.add(g.d); return x; })} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left">
            <span className="w-20 shrink-0 text-xl font-bold tabular-nums text-slate-900">Ø {g.d ? Number(g.d.toFixed(1)) : '?'}</span>
            <span className="min-w-0 flex-1"><span className="block font-semibold text-slate-900">{g.list.length} mol{g.list.length === 1 ? 'y' : 'ies'}</span>
              <span className="block text-sm text-slate-600">{[g.n('free') && `${g.n('free')} free`, g.n('batch') && `${g.n('batch')} on a batch`, g.n('marked') && `${g.n('marked')} marked in use`, g.n('out') && `${g.n('out')} out of use`].filter(Boolean).join(' · ')}</span></span>
            {!all && <span aria-hidden className={`text-slate-500 ${shown ? 'rotate-90' : ''}`}>›</span>}</button>
          {shown && <ul className="divide-y divide-slate-100 border-t border-slate-100">{g.list.map((m) => { const s = molyState(m); return (
            <li key={m.id} className="px-4 py-2.5">
              <div className="flex items-start gap-3"><div className="min-w-0 flex-1"><p className="font-semibold leading-snug text-slate-900">{named(m)}</p>
                  <p className="break-all font-mono text-[11px] text-slate-500">{m.moly_no}</p>
                  <p className="mt-0.5 text-sm text-slate-700">{m.cycles ? <>{m.last_at && `Last ${day(m.last_at)}`}{m.last_machine ? ` on ${m.last_machine}` : ''}{m.hours ? ` · ${Number(m.hours).toLocaleString('en-IN')} h grown` : ''}</> : 'No cycle written down yet'}</p></div>
                <div className="shrink-0 text-right"><p className="text-xl font-bold leading-tight tabular-nums text-slate-900">{m.cycles}</p><p className="text-xs text-slate-600">cycle{m.cycles === 1 ? '' : 's'}</p></div></div>
              <div className="mt-1 flex flex-wrap items-center gap-2">{s === 'batch' ? <Link href={`/batch?id=${m.batch_id}`} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-slate-900 underline"><Pill tone={m.growing ? 'green' : 'blue'}>{m.growing ? 'Growing' : 'Waiting'}</Pill><PeCode no={m.batch_no!} hint={{ kind: 'batch', machine: m.machine, run: m.run }} /></Link>
                  : <Pill tone={s === 'free' ? 'green' : s === 'marked' ? 'amber' : 'neutral'}>{s === 'free' ? 'Free' : s === 'marked' ? 'Marked in use, on no batch' : 'Out of use'}</Pill>}
                {s === 'out' && m.why && <span className="text-sm text-slate-600">{m.why}</span>}
                {admin && s !== 'batch' && (more === m.id ? <span className="flex flex-wrap gap-2">{s !== 'free' && <button type="button" onClick={() => setFix({ rows: [m], to: 'available' })} className="press min-h-11 rounded-xl px-3 text-sm font-semibold text-slate-800 ring-1 ring-inset ring-slate-300">Give back</button>}
                    {s !== 'out' && <button type="button" onClick={() => setFix({ rows: [m], to: 'scrapped' })} className="press min-h-11 rounded-xl px-3 text-sm font-semibold text-red-700 ring-1 ring-inset ring-red-300">Out of use</button>}</span>
                  : <button type="button" onClick={() => setMore(m.id)} aria-label={`Correct ${named(m)}`} className="press ml-auto min-h-11 rounded-xl px-3 text-sm font-semibold text-slate-700 underline">Correct</button>)}</div>
            </li>); })}</ul>}
        </div>); })}
      {!groups.length && <Empty>No moly found.</Empty>}
      <p className="text-xs text-slate-600">Cycles are counted for the batches whose molies are written down. Older Kodllin cycles are not in the number.</p>
      {fix && <FixMolies molies={fix.rows.map((m) => ({ id: m.id, name: `${named(m)} · ${m.moly_no}` }))} to={fix.to} close={() => setFix(null)} done={() => { setFix(null); setMore(null); void reload(); onChange(); }} />}
    </section>);
}
