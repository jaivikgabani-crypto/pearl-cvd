'use client';
import { useState } from 'react';
import Num from '@/components/Num';
import SignOff from '@/components/SignOff';
import { act, type Floor, type Machine } from '@/lib/floor';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';

export default function Checklist({ m, floor, done }: { m: Machine; floor: Floor; done: () => void }) {
  const { person } = useSession();
  const [step, setStep] = useState<number | null>(null); const [remark, setRemark] = useState(''); const [val, setVal] = useState(''); const [signing, setSigning] = useState(false);
  if (!person) return null;
  const allDone = m.checklist_done.length >= floor.checklist_steps.length;
  return (
    <div className="space-y-3">
      <h2 className="text-lg font-bold">Machine cleaning · {m.checklist_done.length}/{floor.checklist_steps.length}</h2>
      <ol className="space-y-2">
        {floor.checklist_steps.map((s) => {
          const ok = m.checklist_done.includes(s.step_no);
          const isNext = !ok && step === null;
          return (
            <li key={s.step_no}>
              <button disabled={ok} onClick={() => { setStep(s.step_no); setRemark(''); setVal(''); }}
                      className={`flex min-h-16 w-full items-center gap-3 rounded-2xl border p-3 text-left ${ok ? 'border-emerald-300 bg-emerald-50' : 'border-slate-200 bg-white'} ${step === s.step_no ? 'ring-2 ring-sky-500' : ''}`}>
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg font-bold ${ok ? 'bg-emerald-600 text-white' : 'bg-slate-100'}`}>{ok ? '✓' : s.step_no}</span>
                <span className="font-semibold">{s.title}{isNext ? '' : ''}</span>
              </button>
              {step === s.step_no && (
                <div className="mt-2 space-y-2 rounded-2xl bg-white p-3 shadow-sm">
                  {/leak rate/i.test(s.title) && <Num label="Leak rate" value={val} onChange={setVal} />}
                  <input className="h-12 w-full rounded-xl border border-slate-300 px-3" placeholder="Remark (optional)" value={remark} onChange={(e) => setRemark(e.target.value)} />
                  <div className="flex gap-2">
                    <button className="h-12 flex-1 rounded-xl bg-slate-900 font-semibold text-white" onClick={() => setSigning(true)}>Done · sign with PIN</button>
                    <button className="h-12 rounded-xl border border-slate-300 px-4" onClick={() => setStep(null)}>Cancel</button>
                  </div>
                </div>)}
            </li>);
        })}
      </ol>
      {allDone && <div className="rounded-2xl bg-emerald-50 p-4 text-emerald-900">All steps done. The machine is available.<button onClick={done} className="mt-2 block h-12 w-full rounded-xl bg-emerald-700 font-semibold text-white">Continue</button></div>}
      {signing && step !== null && (
        <SignOff title={`Step ${step}`} allowOther onCancel={() => setSigning(false)} onSigned={async (who) => {
          let runId = m.checklist_run_id;
          if (!runId || m.state === 'prep_needed') { runId = uuid(); await act('checklist.start', { run_id: runId, machine_id: m.id }, person.id); }
          await act('checklist.step', { run_id: runId, machine_id: m.id, step_no: step, done_by: who.id, remark: remark.trim(), pin_verified: true, value: val ? Number(val) : null }, person.id);
          setSigning(false); setStep(null);
        }} />)}
    </div>
  );
}
