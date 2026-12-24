'use client';
// The shift handover of one machine (owner 24-12-2026): open plans with the time left, the last thing seen, who wrote it, and "Got it" with one tap (no PIN).
// Shown when the machine is tapped on the board, on top of a new reading and on the machine page. Nothing to know = nothing shown.
import { useEffect, useState } from 'react';
import { Glyph } from '@/components/Icon';
import { usePinGate } from '@/components/SignOff';
import { Busy } from '@/components/ui';
import { act, type Machine } from '@/lib/floor';
import { isOwner } from '@/lib/desk';
import { byLine, cellNos, countdown, handoverOf, NO_PLAN, planGap, planPayload, type Plan, seenLine, unreadFor } from '@/lib/shiftHandover';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import PlanPicker from './PlanPicker';

const TONE = { red: 'bg-red-500/10 text-red-700', amber: 'bg-amber-500/10 text-amber-800', sky: 'bg-sky-500/10 text-sky-800' };
export default function HandoverCard({ m, act: canAct, quiet }: { m: Machine; /** plans can be added and closed here (the machine page) */ act?: boolean; /** say so when there is nothing to hand over */ quiet?: boolean }) {
  const { person, boot, can } = useSession(); const { gate, pinEl } = usePinGate(); const [now, setNow] = useState(() => Date.now()); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const [adding, setAdding] = useState(false); const [plan, setPlan] = useState<Plan>(NO_PLAN);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  if (m.state !== 'operational' || m.cycle?.shutdown_at) return null;
  const h = handoverOf(m, now, cellNos(m.batch?.cells)); const mine = !!person && !isOwner(person, boot) && can('floor.reading'); const unread = unreadFor(h, person?.id); const mayAct = !!canAct && mine;
  if (!h.items.length && !mayAct) return quiet ? <p className="rounded-xl bg-emerald-500/10 px-3 py-2 text-sm font-medium text-emerald-900">Nothing to hand over · continue running</p> : null;
  const seen = async () => { setBusy(true); setErr(''); try { await act('handover.seen', { seen_id: uuid(), machine_id: m.id, cycle_id: m.cycle?.id }, person!.id); } catch (e) { setErr(e instanceof Error ? e.message : 'Not saved: try again'); } finally { setBusy(false); } };
  const close = (id: string, how: 'done' | 'cancelled', t: string) => gate(`${how === 'done' ? 'Done' : 'Cancel'}: ${t}`, async (who) => { await act('plan.close', { machine_id: m.id, cycle_id: m.cycle?.id, plan_id: id, how, signed_by: who.id }, person!.id); });
  const add = () => { const g = plan.items.length ? planGap(plan.items) : 'Pick a plan first.'; setErr(g ?? ''); if (g) return;
    gate(`Plan for ${m.code}`, async (who) => { await act('plan.add', { machine_id: m.id, cycle_id: m.cycle?.id, ...planPayload(plan), signed_by: who.id }, person!.id); setAdding(false); setPlan(NO_PLAN); }); };
  const iAmLast = h.last?.by_id === person?.id;
  return (<>
    <section aria-label="Shift handover" className={`rounded-2xl bg-white p-3 text-left shadow-sm ring-1 ${unread ? 'ring-2 ring-sky-600/60' : 'ring-slate-900/5'}`}>
      <div className="flex items-center gap-2"><Glyph k="handover" className="h-5 w-5 shrink-0 text-sky-700" /><h3 className="min-w-0 flex-1 font-semibold">Shift handover</h3>
        {unread && <span className="rounded-full bg-sky-700 px-2 py-0.5 text-xs font-semibold text-white">Unread</span>}</div>
      {h.items.length === 0 && <p className="mt-1 text-sm text-slate-600">Nothing to hand over · continue running</p>}
      <ul className="mt-1 divide-y divide-slate-100">{h.items.map((i) => { const c = i.plan?.due_at ? countdown(i.plan.due_at, now) : null; return <li key={i.id} className="py-2">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px]"><span className={`font-semibold ${i.serious ? 'text-red-700' : 'text-slate-900'}`}>{i.text}</span>{c && <span className={`rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums ${TONE[c.tone]}`}>{c.t}</span>}</p>
        <div className="flex items-center gap-2"><p className="min-w-0 flex-1 truncate text-xs text-slate-600">{i.kind === 'plan' ? 'Plan' : i.kind === 'report' ? 'Defect report' : 'Observed'} · {byLine(i)}</p>
          {mayAct && i.plan && <>{i.plan.kind !== 'shut' && <button type="button" onClick={() => close(i.id, 'done', i.text)} className="min-h-9 rounded-lg px-3 text-sm font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-600/40">Done</button>}
            <button type="button" onClick={() => close(i.id, 'cancelled', i.text)} className="min-h-9 rounded-lg px-3 text-sm font-semibold text-slate-700 ring-1 ring-inset ring-slate-300">Cancel</button></>}</div></li>; })}</ul>
      {h.last && <div className="mt-1 flex items-center gap-2 border-t border-slate-100 pt-2"><p className={`min-w-0 flex-1 text-xs font-medium ${h.seen.length ? 'text-emerald-800' : 'text-amber-800'}`}>{h.seen.length ? '✓ ' : ''}{seenLine(h)}</p>
        {mine && !iAmLast && !h.seen.some((s) => s.by_id === person?.id) && <button type="button" disabled={busy} onClick={() => void seen()} className="press min-h-11 shrink-0 rounded-xl bg-sky-700 px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? <Busy>Saving…</Busy> : '✓ Got it'}</button>}</div>}
      {err && !adding && <p className="mt-1 text-sm font-medium text-red-700" role="alert">{err}</p>}
      {mayAct && (adding ? <div className="mt-2 space-y-2"><PlanPicker m={{ ...m, handover: null }} value={plan} onChange={(p) => { setPlan(p); setErr(''); }} title="New plan" />{err && <p className="text-sm font-medium text-red-700" role="alert">{err}</p>}
        <div className="flex gap-2"><button type="button" onClick={() => { setAdding(false); setPlan(NO_PLAN); setErr(''); }} className="h-12 flex-1 rounded-xl font-semibold text-slate-700 ring-1 ring-inset ring-slate-300">Back</button>
          <button type="button" onClick={add} className="h-12 flex-[2] rounded-xl bg-slate-900 font-semibold text-white">Save plan · PIN</button></div></div>
        : <button type="button" onClick={() => setAdding(true)} className="mt-1 min-h-11 text-sm font-semibold text-sky-700">+ Add a plan for the next shift</button>)}
    </section>{pinEl}</>);
}
