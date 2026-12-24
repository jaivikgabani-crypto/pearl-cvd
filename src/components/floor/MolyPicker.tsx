'use client';
// One moly slot, step by step (owner 09-12-2026 "all the molies in capsules look cluttered"):
// top moly: diameter → thickness → number; bottom moly: diameter → groove or flat → thickness → groove / ring → number.
// One row of choices at a time; a step with one choice is taken by itself; the path so far can be tapped to go back.
import { useMemo, useState } from 'react';
import { bySize, diameter, extras, grooveNo, isFlat, isGroove, kindName, type Moly, molyName, serial, thickness } from '@/lib/moly';

type Step = 'd' | 'k' | 't' | 'x';
const NAME: Record<Step | 'n', string> = { d: 'Diameter', k: 'Flat or groove', t: 'Thickness', x: 'Groove / ring', n: 'Number' };
const n2 = (v: number | null) => (v == null ? '?' : String(Number(v.toFixed(2))));
const KEY: Record<Step, (m: Moly) => string> = {
  d: (m) => n2(diameter(m)), t: (m) => n2(thickness(m)), k: (m) => kindName(m),
  x: (m) => [isGroove(m) ? grooveNo(m) : null, ...(isGroove(m) ? extras(m) : [])].filter(Boolean).join(' · ') || 'plain',
};
const SHOW: Record<Step, (v: string) => string> = { d: (v) => `${v} mm`, t: (v) => `${v} mm`, k: (v) => v, x: (v) => v };
const ORDER: Record<Step, (a: string, b: string) => number> = {
  d: (a, b) => Number(b) - Number(a), t: (a, b) => Number(a) - Number(b),
  k: (a, b) => (a === 'Groove' ? -1 : b === 'Groove' ? 1 : a.localeCompare(b)), x: (a, b) => a.localeCompare(b, 'en', { numeric: true }),
};

/** 0165: Kodllin still had it as in use, but no live batch has it */
const WasUsed = () => <span className="ml-1.5 inline-block whitespace-nowrap rounded-full bg-amber-400/20 px-2 py-0.5 align-middle text-[11px] font-medium text-amber-900">was marked in use</span>;

export default function MolyPicker({ label, hint, prefer, molies, value, onChange, open, setOpen }: {
  label: string; hint: string; prefer: 'flat' | 'groove' | 'all'; molies: Moly[]; value: Moly | null; onChange: (m: Moly | null) => void; open: boolean; setOpen: (v: boolean) => void;
}) {
  const [chosen, setChosen] = useState<Partial<Record<Step, string>>>({}); const [anyType, setAnyType] = useState(false); const [q, setQ] = useState('');
  // the top moly is flat: no type step (unless "any type"); the bottom and middle ask flat or groove after the diameter
  const flatOnly = prefer === 'flat' && !anyType;
  const steps = useMemo<Step[]>(() => (flatOnly ? ['d', 't', 'x'] : ['d', 'k', 't', 'x']), [flatOnly]);
  const base = useMemo(() => molies.filter((m) => !flatOnly || isFlat(m)), [molies, flatOnly]);
  // walk the steps: each chosen (or only) value narrows the list; the first step with a real choice is the one to ask
  const { list, path, ask, opts } = useMemo(() => {
    let list = base; const path: { st: Step; v: string; auto: boolean }[] = [];
    for (const st of steps) {
      const counts = new Map<string, number>(); for (const m of list) counts.set(KEY[st](m), (counts.get(KEY[st](m)) ?? 0) + 1);
      const vals = [...counts.keys()].sort(ORDER[st]);
      const v = chosen[st] && counts.has(chosen[st]!) ? chosen[st]! : vals.length === 1 ? vals[0] : null;
      if (v == null) return { list, path, ask: st as Step | 'n', opts: vals.map((x) => [x, counts.get(x)!] as const) };
      list = list.filter((m) => KEY[st](m) === v); path.push({ st, v, auto: !chosen[st] });
    }
    return { list: [...list].sort(bySize), path, ask: 'n' as Step | 'n', opts: [] as (readonly [string, number])[] };
  }, [base, chosen, steps]);
  const back = (st: Step) => setChosen((c) => { const out: Partial<Record<Step, string>> = {}; for (const s of steps) { if (s === st) break; if (c[s]) out[s] = c[s]; } return out; });
  const t = q.trim().toLowerCase().replace(/^#/, '');
  const found = t ? molies.filter((m) => `${molyName(m)} ${m.moly_no}`.toLowerCase().includes(t) || serial(m) === t).sort(bySize).slice(0, 30) : null;
  const pick = (m: Moly) => { setOpen(false); setQ(''); setChosen({}); onChange(m); };   // onChange last: it may open the next slot
  const twice = new Set(list.map(serial).filter((x, i, a) => a.indexOf(x) !== i));

  return (
    <div className="rounded-xl ring-1 ring-slate-200" role="group" aria-label={label}>
      <div className="flex items-center gap-3 p-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-slate-600">{label} <span className="font-normal normal-case tracking-normal">· {hint}</span></p>
          {value ? <><p className="font-semibold leading-snug">{molyName(value)}{value.was_used && <WasUsed />}</p><p className="break-all font-mono text-[11px] text-slate-500">{value.moly_no}</p></>
            : <p className="text-sm text-slate-500">Not chosen</p>}
        </div>
        {value && !open && <button type="button" onClick={() => onChange(null)} aria-label={`Remove ${label.toLowerCase()}`} className="flex h-10 w-10 items-center justify-center rounded-full text-lg text-slate-500">×</button>}
        <button type="button" onClick={() => setOpen(!open)} className={`h-10 shrink-0 rounded-full px-4 text-sm font-semibold ${open ? 'bg-slate-100 text-slate-700' : value ? 'bg-slate-100 text-slate-800' : 'bg-violet-600 text-white'}`}>
          {open ? 'Close' : value ? 'Change' : 'Choose'}</button>
      </div>
      {open && (
        <div className="space-y-3 border-t border-slate-100 p-3">
          {/* the path so far: tap a step to choose it again */}
          {!found && (path.length > 0 || flatOnly) && <ol aria-label="Chosen so far" className="flex flex-wrap items-center gap-1 text-sm">
            {flatOnly && <li className="rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">Flat</li>}
            {path.map((p) => <li key={p.st} className="flex items-center gap-1"><span aria-hidden className="text-slate-300">›</span>
              <button type="button" onClick={() => back(p.st)} disabled={p.auto} aria-label={`${NAME[p.st]} ${SHOW[p.st](p.v)}${p.auto ? '' : ', change'}`}
                className={`rounded-full px-2.5 py-1 font-semibold ${p.auto ? 'bg-slate-50 text-slate-500' : 'bg-violet-100 text-violet-900'}`}>{SHOW[p.st](p.v)}</button></li>)}
          </ol>}
          {found ? (found.length ? <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-xl ring-1 ring-slate-200">{found.map((m) => (
              <li key={m.id}><button type="button" onClick={() => pick(m)} className="min-h-12 w-full px-3 py-2 text-left"><span className="block font-medium">{molyName(m)}{m.was_used && <WasUsed />}</span><span className="block font-mono text-[11px] text-slate-500">{m.moly_no}</span></button></li>))}</ul>
            : <p className="text-sm text-slate-500">No free moly matches “{q}”.</p>)
          : !base.length ? <p className="text-sm text-slate-500">No free {flatOnly ? 'flat ' : ''}moly.</p>
          : ask !== 'n' ? (
            <div role="group" aria-label={NAME[ask]}>
              <p className="mb-1.5 text-xs font-medium text-slate-600">{NAME[ask]}</p>
              <div className="grid grid-cols-3 gap-2">
                {opts.map(([v, n]) => <button key={v} type="button" onClick={() => setChosen((c) => ({ ...c, [ask]: v }))}
                  className="press flex min-h-14 flex-col items-center justify-center rounded-xl bg-white px-2 text-center ring-1 ring-inset ring-slate-300">
                  <b className="text-base leading-tight">{SHOW[ask](v)}</b><span className="text-[11px] text-slate-500">{n} free</span></button>)}
              </div>
            </div>)
          : (
            <div role="group" aria-label="Number">
              <p className="mb-1.5 text-xs font-medium text-slate-600">Number · tap to use</p>
              <div className="flex flex-wrap gap-2">
                {list.map((m) => (
                  <button key={m.id} type="button" onClick={() => pick(m)} aria-label={molyName(m)} title={m.moly_no}
                    className="press flex min-h-12 min-w-14 flex-col items-center justify-center rounded-xl bg-violet-600 px-3 font-bold text-white">
                    #{serial(m) ?? '?'}{twice.has(serial(m)) && <span className="font-mono text-[10px] font-normal text-white/80">{m.moly_no}</span>}{m.was_used && <span className="text-[10px] font-medium text-white/90">was marked in use</span>}</button>))}
              </div>
            </div>)}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 pt-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} type="search" inputMode="search" aria-label={`Search ${label.toLowerCase()}`}
              placeholder="or search, e.g. #3" className="h-10 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm" />
            {prefer === 'flat' && <button type="button" onClick={() => { setAnyType(!anyType); setChosen({}); }} className="text-sm font-medium text-slate-500 underline">{anyType ? 'Flat only' : 'Any type'}</button>}
          </div>
        </div>)}
    </div>);
}
