'use client';
// "Edit job details" (owner 25-12-2026): a plain Admin, never the owner, corrects an open laser or polish job in place, with PIN and reason. The job, its
// pieces and its hand-over stay as they are; before and after are kept in admin_overrides (server job_edit, 0175).
import { useState } from 'react';
import Sheet from '@/components/Sheet';
import { usePinGate } from '@/components/SignOff';
import { AimFields, aimOf, badAim } from '@/components/SrTarget';
import { Button } from '@/components/ui';
import { isOwner } from '@/lib/desk';
import { act } from '@/lib/floor';
import { LASER_PROCESSES, refreshLaser } from '@/lib/laser';
import { mayEditJob, type OpenJob } from '@/lib/openJob';
import { uuid } from '@/lib/outbox';
import { refreshPolish, SIDES } from '@/lib/polish';
import { SEED_REMOVE } from '@/lib/seedHeight';
import { useSession } from '@/lib/session';

type Of = Pick<OpenJob, 'dept' | 'id' | 'processes' | 'sr_target_um' | 'target_um' | 'slices_per' | 'notes' | 'side'>;
const box = 'mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base'; const chip = (on: boolean) => `min-h-11 rounded-xl px-4 font-semibold ${on ? 'bg-sky-700 text-white' : 'border border-slate-300 bg-white text-slate-800'}`;

function EditSheet({ job, title, close }: { job: Of; title: string; close: () => void }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate(); const [id] = useState(() => uuid()); const [err, setErr] = useState('');
  const [procs, setProcs] = useState<string[]>(job.processes ?? []); const [sr, setSr] = useState(String(job.target_um ?? job.sr_target_um ?? '')); const [per, setPer] = useState(String(job.slices_per ?? '')); const [notes, setNotes] = useState(job.notes ?? ''); const [side, setSide] = useState(job.side ?? null); const [why, setWhy] = useState('');
  const laser = job.dept === 'laser'; const { um, slices } = aimOf(procs, sr, per);
  const same = notes.trim() === (job.notes ?? '').trim() && (laser ? [...procs].sort().join() === [...(job.processes ?? [])].sort().join() && um === (job.target_um ?? job.sr_target_um ?? null) && slices === (job.slices_per ?? null) : side === (job.side ?? null));
  const go = () => {
    if (laser && !procs.length) return setErr('Tick at least one process.'); const bad = laser && badAim(procs, sr, per); if (bad) return setErr(bad);
    if (same) return setErr('Nothing is changed yet.'); if (!why.trim()) return setErr('Write why, in one line. The owner reads it.'); setErr('');
    gate(title, async (who) => {
      await act('job.edit', { override_id: id, dept: job.dept, job_id: job.id, reason: why.trim(), signed_by: who.id, set: { notes: notes.trim() || null, ...(laser ? { processes: procs, target_um: um, slices_per: slices, sr_target_um: procs.includes(SEED_REMOVE) ? um : null } : { side }) } }, person!.id);
      void (laser ? refreshLaser(true) : refreshPolish(true)); close();
    });
  };
  return <><Sheet label={title} title={title} close={close} footer={<>{err && <p role="alert" className="text-sm font-medium text-red-700">{err}</p>}<Button big full onClick={go}>Save correction · PIN</Button></>}>
    {laser ? <>
      <fieldset><legend className="mb-1 text-sm font-medium">Processes</legend><div className="flex flex-wrap gap-2">{LASER_PROCESSES.map((p) => <button key={p} type="button" aria-pressed={procs.includes(p)} onClick={() => setProcs((x) => (x.includes(p) ? x.filter((y) => y !== p) : [...x, p]))} className={chip(procs.includes(p))}>{p}</button>)}</div></fieldset>
      <AimFields procs={procs} h={sr} setH={setSr} n={per} setN={setPer} />
    </> : <fieldset><legend className="mb-1 text-sm font-medium">Side to polish</legend><div className="flex flex-wrap gap-2">{SIDES.map((s) => <button key={s.v} type="button" aria-pressed={side === s.v} onClick={() => setSide(s.v)} className={chip(side === s.v)}>{s.label}</button>)}</div></fieldset>}
    <label className="block text-sm font-medium">Remarks<input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} className={box} /></label>
    <label className="block text-sm font-medium">Reason (needed)<input value={why} onChange={(e) => setWhy(e.target.value)} maxLength={300} placeholder="One line: what was wrong" className={box} /></label>
    <p className="text-xs text-slate-600">The job stays open, its pieces and its hand-over stay as they are. Kept for good with your name, before and after. The owner sees it.</p>
  </Sheet>{pinEl}</>;
}
/** the button, only for who may */
export default function JobEdit({ job, title }: { job: Of; title: string }) {
  const { person, boot, online } = useSession(); const [open, setOpen] = useState(false);
  if (!mayEditJob(person?.role, isOwner(person, boot))) return null;
  return <><Button kind="secondary" full disabled={!online} onClick={() => setOpen(true)}>Edit job details</Button>{open && <EditSheet job={job} title={`Edit ${title}`} close={() => setOpen(false)} />}</>;
}
