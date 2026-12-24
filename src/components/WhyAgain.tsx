'use client';
// A lot that goes to the laser or to polish a second time (owner 24-12-2026, 0173): the earlier pass stays as it is, this one says why it is needed.
import { type Dept, WHY } from '@/lib/passes';

export default function WhyAgain({ dept, before, why, setWhy, must }: { dept: Dept; /** the pass before: its job no. and work */ before: { no: string | null; what: string }; why: string; setWhy: (s: string) => void; must: boolean }) {
  return (
    <section className={`space-y-3 rounded-2xl bg-white p-4 shadow-sm ${must && !why.trim() ? 'ring-2 ring-amber-500' : ''}`} aria-label="Why again">
      <div><h2 className="font-semibold">Why {dept === 'polish' ? 'polish' : 'the laser'} again?</h2>
        <p className="text-sm text-slate-600">Done before in this round: {before.what}{before.no ? ` · ${before.no}` : ''}. That pass keeps its own heights and ct.</p></div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Reason">{WHY[dept].map((x) => (
        <button key={x} type="button" aria-pressed={why === x} onClick={() => setWhy(why === x ? '' : x)} className={`min-h-11 rounded-xl px-3 text-sm font-semibold ring-1 ring-inset ${why === x ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-300'}`}>{x}</button>))}</div>
      <input className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3" aria-label="Other reason" placeholder="Or write it" maxLength={140} value={WHY[dept].includes(why) ? '' : why} onChange={(e) => setWhy(e.target.value)} />
    </section>);
}
