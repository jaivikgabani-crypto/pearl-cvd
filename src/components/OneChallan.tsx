'use client';
// One challan for several jobs going to the same party (owner 09-12-2026): e.g. several chocolates issued to the outside
// laser party on different days, or several cylinder lots to the same refiller. Pick the jobs → one challan.
import Link from 'next/link';
import { type ReactNode, useMemo, useState } from 'react';
import { CHALLAN_BACK, type ChallanType } from '@/components/Issued';

export type ChallanItem = { id: string; no: string | null; party: string; sub?: string; title?: ReactNode };   // title: machine + run name

export default function OneChallan({ type, items, label = 'One challan for several jobs' }: { type: ChallanType; items: ChallanItem[]; label?: string }) {
  const [open, setOpen] = useState(false); const [picked, setPicked] = useState<string[]>([]);
  const ready = items.filter((i) => i.no);   // a job without its number yet (not synced) cannot go on a challan
  const groups = useMemo(() => {
    const g = new Map<string, ChallanItem[]>();
    for (const i of ready) g.set(i.party, [...(g.get(i.party) ?? []), i]);
    return [...g.entries()].filter(([, xs]) => xs.length > 1);
  }, [ready]);
  if (!groups.length) return null;
  const party = ready.find((i) => i.id === picked[0])?.party;
  const toggle = (i: ChallanItem) => setPicked((p) => (p.includes(i.id) ? p.filter((x) => x !== i.id) : i.party === party ? [...p, i.id] : [i.id]));
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="press h-12 w-full rounded-2xl border border-slate-300 bg-white px-4 font-semibold text-slate-800">{label}</button>;
  return (
    <section aria-label={label} className="surface space-y-3 rounded-2xl p-4">
      <div className="flex items-center justify-between gap-2"><h2 className="font-semibold">{label}</h2>
        <button type="button" onClick={() => { setOpen(false); setPicked([]); }} className="text-sm font-semibold text-slate-500">Close</button></div>
      <p className="text-sm text-slate-600">Tick the jobs going to the same party. They print on one challan; each job keeps its own scan code to receive it.</p>
      {groups.map(([name, xs]) => (
        <fieldset key={name} className="space-y-1">
          <legend className="flex w-full items-center justify-between text-sm font-semibold text-slate-700">{name}
            <button type="button" className="text-sky-700" onClick={() => setPicked(xs.map((x) => x.id))}>All {xs.length}</button></legend>
          {xs.map((i) => (
            <label key={i.id} className="flex min-h-12 items-center gap-3 rounded-xl px-2 hover:bg-slate-50">
              <input type="checkbox" className="h-5 w-5" checked={picked.includes(i.id)} onChange={() => toggle(i)} aria-label={`${i.no} for one challan`} />
              <span className="min-w-0">{i.title ? <span className="block text-[15px]">{i.title}</span> : <span className="block font-mono text-sm font-semibold">{i.no}</span>}{i.sub && <span className="block truncate text-xs text-slate-500">{i.sub}</span>}</span>
            </label>))}
        </fieldset>))}
      {picked.length > 1
        ? <Link href={`/challan?type=${type}&ids=${picked.join(',')}&one=1&back=${CHALLAN_BACK[type]}`} className="press flex h-14 items-center justify-center rounded-2xl bg-slate-900 text-lg font-semibold text-white">Print one challan · {picked.length} jobs</Link>
        : <p className="text-center text-sm text-slate-500">Tick at least 2 jobs of one party.</p>}
    </section>);
}
