'use client';
import { PeCode } from '@/components/PeCode';
import { batchHint } from '@/lib/floor';
import { type Majority, majorityText, type Plan } from '@/lib/nextCycle';

/** what the save will be, said live as pieces go on (0205): the batch's next cycle, or a new batch */
export default function NextBanner({ plan, top, asNew, onNew }: { plan: Plan; top: Majority | null; asNew: boolean; onNew: (v: boolean) => void }) {
  const m = plan.m ?? top; if (!m || m.parent.state === 'final' || m.parent.state === 'continued' || m.parent.state === 'bare') return null;
  const on = plan.kind !== 'new'; const name = plan.kind === 'next'
    ? <PeCode no={plan.batch.batch_no} hint={batchHint(plan.batch)} serial={false} />
    : <PeCode no={m.parent.no} hint={{ kind: 'batch', machine: m.parent.machine, run: m.parent.run, cycle: m.parent.cycle }} serial={false} />;
  return (
    <section className={`rounded-2xl p-3 ring-1 ring-inset ${on ? 'bg-emerald-500/10 ring-emerald-600/30' : 'bg-slate-500/10 ring-slate-300'}`} aria-label="Continuation" aria-live="polite">
      <p className="text-sm font-semibold text-slate-900">{on ? <>Continues {name} → C{m.parent.cycle + 1}</> : asNew ? <>New batch (C1), not the next cycle of {name}</> : <>New batch (C1)</>}</p>
      <p className="text-xs text-slate-700">{majorityText(m)}{plan.kind === 'after' ? ' · that batch is closed: a new one goes on from it' : ''}</p>
      {(on || asNew) && <button type="button" onClick={() => onNew(!asNew)} className="press mt-2 min-h-11 rounded-xl bg-white px-4 text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-300">{asNew ? `Continue it as C${m.parent.cycle + 1} instead` : 'Start as new batch'}</button>}
    </section>);
}
