'use client';
// On top of the machine page while prep or shut-down work is half done (owner 25-12-2026): the batch, the steps done, the next one and one button.
// It stood under "Clean · free" before. Rules: lib/prepView.ts. The owner sees it without the button (view only, 15-12-2026).
import type { View } from './Overview';
import { PeCode } from '@/components/PeCode';
import { Card } from '@/components/ui';
import { isOwner } from '@/lib/desk';
import { batchHint, type Floor, type Machine } from '@/lib/floor';
import { agoShort } from '@/lib/prepFlow';
import { type PrepStep, prepView } from '@/lib/prepView';
import { useSession } from '@/lib/session';

const RIGHT = { checklist: 'floor.checklist', start: 'floor.start_cycle', end: 'floor.end_cycle' } as const;
const LOOK: Record<PrepStep['state'], { c: string; sign: string; word: string }> = {
  done: { c: 'bg-emerald-500/10 text-emerald-800', sign: '✓', word: 'done' }, part: { c: 'bg-sky-500/15 text-sky-900', sign: '◐', word: 'half done' },
  fail: { c: 'bg-red-500/10 text-red-800', sign: '✕', word: 'not passed' }, todo: { c: 'bg-slate-500/10 text-slate-600', sign: '○', word: 'to do' } };

/** may this person go on with it here? */
export function useMayPrep(m: Machine, floor: Floor) {
  const { person, boot, can } = useSession(); const v = prepView(m, floor); const waiting = (floor.batches ?? []).filter((b) => b.id !== m.batch?.id && !b.final).length;
  return { v, waiting, may: !!v && !!person && !isOwner(person, boot) && can(RIGHT[v.view]) && (v.view !== 'start' || !!v.batch || waiting > 0) };
}
export default function PrepCard({ m, floor, go }: { m: Machine; floor: Floor; go: (v: View) => void }) {
  const { v, waiting, may } = useMayPrep(m, floor); if (!v) return null;
  const b = v.batch; const ct = b ? Number(b.weight_now ?? b.total_weight ?? 0) : 0; const at = v.steps.findIndex((s) => s.state !== 'done');
  return <section aria-label={v.kind === 'shutdown' ? 'Shut-down progress' : 'Prep progress'}><Card>
    {b ? <p className="mb-1.5 flex flex-wrap items-center gap-2"><span className="flex min-w-0 text-xl"><PeCode no={b.batch_no} hint={batchHint(b, m)} now /></span>
      {v.cycle && <span className="rounded-lg bg-slate-500/10 px-2.5 py-1 text-base font-semibold leading-none text-slate-800">Cycle {v.cycle}{v.kind === 'prep' ? ' next' : ''}</span>}</p> : null}
    <p className="text-xl font-bold">{v.title}</p>
    <p className="text-sm text-slate-600">{b ? [`${b.total_pieces} pcs`, ct > 0 && `${ct.toFixed(2)} ct`].filter(Boolean).join(' · ') : waiting ? `${waiting} batch${waiting > 1 ? 'es' : ''} waiting` : 'No batch waiting'}</p>
    <ol className="mt-3 flex flex-wrap gap-1.5">{v.steps.map((s, i) => { const l = LOOK[s.state];
      return <li key={s.name} aria-label={`${s.name}: ${s.note ?? l.word}`} aria-current={i === at ? 'step' : undefined} className={`rounded-full px-2.5 py-1 text-sm font-medium ${l.c} ${i === at ? 'ring-2 ring-inset ring-sky-600' : ''}`}>
        <span aria-hidden>{l.sign} </span>{s.name}{s.note ? ` · ${s.note}` : ''}</li>; })}</ol>
    <p className="mt-3 text-base"><span className="text-slate-600">Next: </span><b className="font-semibold text-slate-900">{v.next}</b></p>
    {v.last && <p className="text-sm text-slate-600">Last: {[v.last.what, v.last.by, agoShort(v.last.at)].filter(Boolean).join(' · ')}</p>}
    {!!m.pending && <p className="mt-3 rounded-lg bg-sky-50 p-2 text-xs text-sky-900">{m.pending} entr{m.pending > 1 ? 'ies' : 'y'} on this phone not synced yet.</p>}
    {may && <button type="button" onClick={() => go(v.view)} className="press mt-3 flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl bg-slate-900 px-5 py-2.5 text-left leading-snug text-lg font-semibold text-white">
      <span>{v.button}{v.kind === 'shutdown' && <span className="block text-sm font-normal text-slate-300">Or resume the cycle, or make the result</span>}</span><span aria-hidden>→</span></button>}
  </Card></section>;
}
