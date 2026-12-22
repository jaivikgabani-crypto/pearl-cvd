'use client';
// Cleaning checklist (owner 20-12-2026): physical cleaning / prep tasks only — Condition check, Pre-leak and Final approved / Methane start
// are signed in the pre-growth SOP (PR #97), so they are hidden here and recorded with the last cleaning sign ("in pre-growth SOP").
// Tick the tasks you did (or Select all), one Name + PIN signs them all in one save; signed tasks stay locked as ✓ Name · Time.
import { useEffect, useState } from 'react';
import SignOff from '@/components/SignOff';
import { actMany, type Floor, type Machine } from '@/lib/floor';
import { uuid } from '@/lib/outbox';
import { announce } from '@/lib/saved';
import { useSession } from '@/lib/session';
import { staffName } from '@/lib/staff';
import { cleaningSteps, sopDuplicate } from '@/lib/sop';
import { supabase } from '@/lib/supabase';

const clock = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });

export default function Checklist({ m, floor, done }: { m: Machine; floor: Floor; done: () => void }) {
  const { person, boot } = useSession();
  const [sel, setSel] = useState<number[]>([]); const [remark, setRemark] = useState(''); const [signing, setSigning] = useState(false);
  const [who, setWho] = useState<Record<number, { by: string | null; at: string }>>({});
  // optimistic signing (owner 21-12-2026): signed steps turn green as soon as the PIN is right; the save runs in the background and
  // is rolled back with a red banner only if the server refuses it. localRun = the run id a first sign is still creating.
  const [pend, setPend] = useState<Record<number, { by: string; at: string }>>({}); const [err, setErr] = useState<string | null>(null);
  const [localRun, setLocalRun] = useState<string | null>(null);
  const run = m.state === 'prep_needed' ? localRun : m.checklist_run_id ?? localRun;
  useEffect(() => {
    if (!run) return;
    void supabase().from('checklist_run_steps').select('step_no, done_by, done_at').eq('run_id', run).then(({ data }) =>
      setWho(Object.fromEntries((data ?? []).map((r: { step_no: number; done_by: string | null; done_at: string }) => [r.step_no, { by: r.done_by, at: r.done_at }]))));
  }, [run, m.checklist_done.length]);
  useEffect(() => {   // the server has them now: the optimistic copies go (a later cleaning run starts clean)
    setPend((x) => { const k = Object.keys(x).filter((n) => !m.checklist_done.includes(Number(n))); return k.length === Object.keys(x).length ? x : Object.fromEntries(k.map((n) => [n, x[Number(n)]])); });
    if (m.checklist_run_id) setLocalRun(null);
  }, [m.checklist_done, m.checklist_run_id]);
  if (!person) return null;
  const steps = floor.checklist_steps.filter((s) => !sopDuplicate(s.title));
  const saved = m.state === 'prep_needed' || !m.checklist_run_id ? [] : m.checklist_done;
  const doneNow = [...new Set([...saved, ...Object.keys(pend).map(Number)])];
  const open = steps.filter((s) => !doneNow.includes(s.step_no)).map((s) => s.step_no);
  const finish = !open.length && m.state === 'cleaning';   // a run begun before this change: only the SOP duplicates are left
  const allDone = !open.length && !finish; const all = open.length > 0 && open.every((n) => sel.includes(n));
  const name = (id: string | null) => staffName(boot, id) ?? '—';
  return (
    <div className="space-y-3">
      <div className="px-1">
        <div className="flex items-baseline justify-between"><h2 className="text-lg font-bold">Machine cleaning</h2>
          <span className="text-sm font-semibold tabular-nums text-slate-600">{steps.length - open.length} of {steps.length} done</span></div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200" aria-hidden>
          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${(100 * (steps.length - open.length)) / Math.max(1, steps.length)}%` }} /></div>
        <p className="mt-2 text-sm text-slate-600">Tick the tasks you did, then sign them all with one PIN. Condition check, pre-leak and methane start are in the pre-growth steps.</p>
      </div>
      {open.length > 1 && <label className="flex min-h-12 items-center gap-3 rounded-2xl bg-white px-3 font-semibold shadow-sm ring-1 ring-slate-900/5">
        <input type="checkbox" className="h-6 w-6" checked={all} onChange={() => setSel(all ? [] : open)} />Select all ({open.length})</label>}
      <ol className="space-y-2">
        {steps.map((s) => {
          const ok = doneNow.includes(s.step_no); const w = who[s.step_no] ?? pend[s.step_no];
          return (
            <li key={s.step_no}>
              <label className={`flex min-h-16 w-full items-center gap-3 rounded-2xl p-3 text-left shadow-sm ring-1 ${ok ? 'bg-emerald-50 ring-emerald-200' : 'bg-white ring-slate-900/5'} ${sel.includes(s.step_no) ? 'ring-2 ring-sky-500' : ''}`}>
                {ok ? <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-lg font-bold text-white" aria-hidden>✓</span>
                  : <input type="checkbox" className="h-7 w-7 shrink-0" checked={sel.includes(s.step_no)} aria-label={s.title}
                      onChange={() => setSel((x) => (x.includes(s.step_no) ? x.filter((n) => n !== s.step_no) : [...x, s.step_no]))} />}
                <span className="min-w-0"><span className={`block font-semibold ${ok ? 'text-emerald-900' : ''}`}>{s.title}</span>
                  {ok && <span className="block text-sm text-emerald-800">✓ {w ? `${name(w.by)} · ${clock(w.at)}` : 'Signed'}</span>}</span>
              </label>
            </li>);
        })}
      </ol>
      {err && <p className="rounded-2xl bg-red-50 p-3 text-sm font-medium text-red-800 ring-1 ring-inset ring-red-200" role="alert">Not saved: {err}. The tasks are open again: sign them again.</p>}
      {(sel.length > 0 || finish) && <div className="space-y-2 rounded-2xl bg-white p-3 shadow-sm">
        <input className="h-12 w-full rounded-xl border border-slate-300 px-3" placeholder="Remark (optional)" value={remark} onChange={(e) => setRemark(e.target.value)} />
        <button className="h-12 w-full rounded-xl bg-slate-900 font-semibold text-white" onClick={() => setSigning(true)}>{finish ? 'Mark cleaning complete' : `Sign ${sel.length} selected`}</button>
      </div>}
      {allDone && <div className="rounded-2xl bg-emerald-50 p-4 text-emerald-900">All cleaning tasks done. The machine is available.<button onClick={done} className="mt-2 block h-12 w-full rounded-xl bg-emerald-700 font-semibold text-white">Continue</button></div>}
      {signing && (
        <SignOff title={finish ? 'Cleaning complete' : `${sel.length} cleaning task${sel.length > 1 ? 's' : ''}`} allowOther onCancel={() => setSigning(false)} onSigned={(p) => {
          const runId = run ?? uuid(); const { mine, auto } = cleaningSteps(floor.checklist_steps, doneNow, sel);
          const step = (n: number, r: string, pin = true) => ({ kind: 'checklist.step', payload: { run_id: runId, machine_id: m.id, step_no: n, done_by: p.id, remark: r, pin_verified: pin, value: null } });
          const list = [...(run ? [] : [{ kind: 'checklist.start', payload: { run_id: runId, machine_id: m.id } }]), ...mine.map((n) => step(n, remark.trim())),
            ...auto.map((n) => step(n, 'Not signed here: done in the pre-growth SOP steps', false))];
          const at = new Date().toISOString(); const nos = [...mine, ...auto];
          // green at once, sheet closed; the save goes on in the background
          setErr(null); if (!run) setLocalRun(runId);
          setPend((x) => ({ ...x, ...Object.fromEntries(nos.map((n) => [n, { by: p.id, at }])) }));
          setSigning(false); setSel([]); setRemark('');
          const drop = () => setPend((x) => Object.fromEntries(Object.entries(x).filter(([k]) => !nos.includes(Number(k)))));
          void actMany(list, person.id, finish ? `Cleaning complete · ${p.name}` : `${mine.length} task${mine.length > 1 ? 's' : ''} signed · ${p.name}`)
            .then(() => { if (auto.length) announce({ level: 'big', title: 'Cleaning checklist done', sub: `${m.code} is available` }); })
            .catch((e: unknown) => { drop(); if (!run) setLocalRun(null); setErr((e as Error)?.message || 'the server did not answer'); });
        }} />)}
    </div>
  );
}
