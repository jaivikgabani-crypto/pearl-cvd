'use client';
// Final needs an Admin (0149, 22-12-2026). Anyone at Result can mark Final; unless an Admin enters their PIN there, it is saved as a request:
// the batch is not locked, and an Admin answers here with one tap + PIN. Shown on Today, on the batch, in Start cycle and on the result.
import { PeCode } from '@/components/PeCode';
import { useState } from 'react';
import { Section } from './ui';
import SignOff from './SignOff';
import { finalRequestLine, finalWarning } from '@/lib/finalCheck';
import { act, useFloor } from '@/lib/floor';
import { isOwner } from '@/lib/desk';
import { isPlainAdmin } from '@/lib/sop';
import { useSession } from '@/lib/session';

/** Approve Final · PIN / Keep for next cycle. On a phone where someone else is signed in, the Admin picks their name and signs. The owner only looks. */
export function FinalDecide({ cycleId, avg, cycleNo, onDone }: { cycleId: string; avg?: number | null; cycleNo: number; onDone?: () => void }) {
  const { person, boot } = useSession(); const [ask, setAsk] = useState<'final.approve' | 'final.keep' | null>(null);
  if (!person || isOwner(person, boot)) return null;
  const self = isPlainAdmin(person, boot);
  if (!self && !boot?.people.some((p) => p.role === 'admin' && !p.owner && p.has_pin)) return <p className="mt-2 text-sm text-slate-600">An Admin approves it on their phone.</p>;
  const warn = finalWarning(avg == null ? null : Number(avg), cycleNo);
  return <div className="mt-2 space-y-2">
    {warn && <p className="text-sm text-amber-900">⚠ {warn}</p>}
    <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
      <button type="button" onClick={() => setAsk('final.keep')} className="press min-h-12 rounded-xl bg-white px-3 text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-300">Keep for next cycle</button>
      <button type="button" onClick={() => setAsk('final.approve')} className="press min-h-12 rounded-xl bg-slate-900 px-3 text-sm font-semibold text-white">Approve Final · PIN</button></div>
    {ask && <SignOff title={ask === 'final.approve' ? 'Approve Final (Admin)' : 'Keep for next cycle (Admin)'} allowOther={!self} allowedRoles={['admin']} onCancel={() => setAsk(null)}
      onSigned={async (who) => { await act(ask, { cycle_id: cycleId, final_approved_by: who.id }, person.id); setAsk(null); onDone?.(); }} />}
  </div>;
}

/** Today: every Final mark that waits for the Admin */
export default function FinalApprovals() {
  const { floor } = useFloor(); const list = floor?.final_requests ?? [];
  if (!list.length) return null;
  return <Section title={`Final approval needed (${list.length})`}><div className="space-y-2">{list.map((r) => (
    <div key={r.cycle_id} className="rounded-2xl bg-amber-50 p-3 shadow-sm ring-1 ring-amber-300">
      <p className="text-[15px] font-semibold text-slate-900">{finalRequestLine(r)}</p>
      <p className="text-sm text-slate-700">{r.output === 'pieces' ? 'Separate pieces' : r.chocolate_no ? <PeCode no={r.chocolate_no} /> : 'Chocolate'}{r.weight != null ? ` · ${Number(r.weight).toFixed(2)} ct` : ''}</p>
      <FinalDecide cycleId={r.cycle_id} avg={r.avg_final} cycleNo={r.cycle_no} />
    </div>))}</div></Section>;
}

/** The Final tick at Result: the thin / first-cycle warning, and who locks it. `now` = an Admin signs on this phone right after the operator. */
export function FinalTick({ on, set, label, avg, cycleNo, admin, now, setNow }: { on: boolean; set: (v: boolean) => void; label: string; avg: number | null; cycleNo: number;
  /** the person signed in is an Admin: their own PIN locks it */ admin: boolean; now: boolean; setNow: (v: boolean) => void }) {
  const { boot } = useSession(); const here = !!boot?.people.some((p) => p.role === 'admin' && !p.owner && p.has_pin);
  const warn = on ? finalWarning(avg, cycleNo) : null;
  return <div className="col-span-2 space-y-2">
    <label className="flex min-h-12 items-center gap-3 text-base font-medium"><input type="checkbox" className="h-6 w-6 shrink-0" checked={on} onChange={(e) => set(e.target.checked)} />{label}</label>
    {warn && <p role="alert" className="rounded-xl bg-amber-400/20 p-3 text-sm font-semibold text-amber-900 ring-1 ring-inset ring-amber-400">⚠ {warn}</p>}
    {on && !admin && <div className="space-y-2 rounded-xl bg-slate-500/10 p-3 text-sm text-slate-800">
      <p>Only an Admin locks Final. Saved without their PIN it waits for them: nothing is locked, and they can still keep it for the next cycle.</p>
      {here && <div className="grid grid-cols-2 gap-2" role="group" aria-label="Final approval">{([[false, 'Admin approves later'], [true, 'Admin is here · PIN']] as const).map(([v, t]) => (
        <button key={t} type="button" aria-pressed={now === v} onClick={() => setNow(v)} className={`press min-h-12 rounded-xl px-2 font-semibold ${now === v ? 'bg-slate-900 text-white' : 'bg-white text-slate-800 ring-1 ring-inset ring-slate-300'}`}>{t}</button>))}</div>}
    </div>}
  </div>;
}
