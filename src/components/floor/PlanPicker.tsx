'use client';
// The floor's plan for the run (owner 14-12-2026: "the plan to do what in the operating, like shut after X hours or continue running").
import { PLANS } from '@/lib/runInsight';
import { useNumKeys } from '@/lib/numkeys';

export type Plan = { plan: string | null; hours: string };

export default function PlanPicker({ value, onChange }: { value: Plan; onChange: (p: Plan) => void }) {
  const nk = useNumKeys();
  return (
    <section aria-label="Plan" className="space-y-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-900/5">
      <h3 className="font-semibold">Plan <span className="text-sm font-normal text-slate-600">(optional)</span></h3>
      <div className="flex flex-wrap gap-2">{PLANS.map((p) => { const on = value.plan === p.key;
        return <button key={p.key} type="button" aria-pressed={on} onClick={() => onChange({ ...value, plan: on ? null : p.key })}
          className={`min-h-10 rounded-full px-3 text-sm font-medium ring-1 ring-inset ${on ? 'bg-sky-500/10 text-sky-800 ring-sky-500/50' : 'text-slate-700 ring-slate-300'}`}>{p.label}</button>; })}</div>
      {value.plan === 'shut_after' && <label className="flex items-center gap-2 text-sm font-medium">Shut after
        <input {...nk} className="h-11 w-20 rounded-xl border border-slate-300 px-2 text-center text-base" aria-label="Hours" value={value.hours}
          onChange={(e) => onChange({ ...value, hours: e.target.value.replace(/[^\d.]/g, '') })} /> hours</label>}
    </section>);
}
