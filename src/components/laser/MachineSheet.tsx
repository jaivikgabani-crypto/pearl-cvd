'use client';
// Which laser machines a lot runs on (22-12-2026, 0150): chosen by the laser, one or several, at Accept or any time while the lot is at the
// laser. No PIN: nothing moves in stock; the sheet says whose name it is saved under and every change is in the audit log. What a machine
// can do is guidance only (best match first), and one machine may hold several lots ("also on PK · PE04-DEC01 · C2").
import { useState } from 'react';
import LotTitle, { laserLot, useLotTexts } from '@/components/LotTitle';
import { Button } from '@/components/ui';
import { act } from '@/lib/floor';
import { isOwner } from '@/lib/desk';
import { allInVault, jobsOnMachine, type Laser, type LaserJob, machineDelta } from '@/lib/laser';
import { sizeKey, sortRoster } from '@/lib/peCode';
import { useSession } from '@/lib/session';

/** the machine chips: tap to put on / take off */
export function MachinePick({ laser, jobId, procs, sizes, value, onChange }: { laser: Laser; jobId: string; procs: string[]; sizes: Parameters<typeof sortRoster>[2]; value: string[]; onChange: (ids: string[]) => void }) {
  const texts = useLotTexts(laser.pending.map((j) => laserLot(j))); const name = (j: LaserJob) => texts[laser.pending.indexOf(j)];
  const list = sortRoster(laser.machines ?? [], procs, sizes); const notes = list.filter((x) => value.includes(x.r.id) && x.why);
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Laser machines">{list.map(({ r, fit }) => {
        const on = value.includes(r.id); const also = jobsOnMachine(laser, r.id).filter((j) => j.id !== jobId);
        return <button key={r.id} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== r.id) : [...value, r.id])}
          className={`min-h-14 rounded-xl px-3 py-1.5 text-left ${on ? 'bg-sky-700 text-white' : 'border border-slate-300 bg-white text-slate-900'}`}>
          <span className="block font-semibold">{on ? '✓ ' : ''}{r.code} <span className="text-sm font-normal">{r.name}</span></span>
          {also.length > 0 ? <span className={`block text-xs ${on ? 'text-white' : 'text-amber-700'}`}>also on {also.map(name).join(', ')}</span>
            : fit === 'fit' && procs.length > 0 && <span className={`block text-xs ${on ? 'text-white' : 'text-emerald-700'}`}>good match</span>}
        </button>; })}</div>
      {notes.length > 0 && <p role="status" className="rounded-xl bg-amber-50 p-2.5 text-sm text-amber-900">{notes.map((x) => `${x.r.code}: ${x.why}`).join(' · ')}. You can still use it.</p>}
    </div>);
}
export const pickFacts = (job: LaserJob | undefined) => ({ procs: job?.processes ?? [], sizes: (job?.inputs ?? []).map((i) => sizeKey(i.length, i.width)) });

/** may this person set machines on this lot now? the laser only (owner 23-12-2026, 0159); never an outside lot, one not accepted yet or one that is all in the vault */
export function useMayLoad() {
  const { person, boot, can } = useSession(); const ok = person?.role === 'laser' && !isOwner(person, boot) && can('laser.receive');
  return (laser: Laser, j: LaserJob, waiting: boolean) => ok && !!laser.machines?.length && !j.outside && !waiting && !allInVault(laser, j);
}

export default function MachineSheet({ job, laser, close }: { job: LaserJob; laser: Laser; close: () => void }) {
  const { person } = useSession(); const [name] = useLotTexts([laserLot(job)]);
  const [was] = useState(() => (laser.job_machines?.[job.id] ?? []).map((m) => m.id)); const [now, setNow] = useState(was);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const d = machineDelta(was, now); const changed = d.add.length + d.remove.length > 0;
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      // the changes are part of the retry id: after a lost connection a different choice must not be answered as the old one
      await act('laser.machines', { job_id: job.id, job_no: job.job_no, ...d }, person!.id, undefined, undefined, { attempt: `laser.machines|${job.id}|${[...d.add].sort()}|${[...d.remove].sort()}` });
      close();
    } catch (e) { setErr(e instanceof Error ? e.message : 'Not saved'); setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 print:hidden sm:items-center" onClick={close}>
      <div role="dialog" aria-modal="true" aria-label={`Machines of ${name}`} onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-3xl bg-white text-slate-900 sm:rounded-3xl">
        <div className="flex items-center gap-2 p-4 pb-2"><div className="flex-1"><h2 className="text-lg font-bold"><LotTitle lot={laserLot(job)} /></h2>
          <p className="text-sm text-slate-600">Machines{job.job_no ? ` · ${job.job_no}` : ''} · tap every machine this lot runs on.</p></div>
          <button type="button" onClick={close} className="press min-h-11 rounded-full px-4 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300">Close</button></div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2"><MachinePick laser={laser} jobId={job.id} {...pickFacts(job)} value={now} onChange={setNow} /></div>
        <div className="space-y-2 border-t border-slate-200 p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
          {err && <p role="alert" className="text-sm font-medium text-red-600">{err}</p>}
          <Button big full disabled={!changed || busy} onClick={() => void save()}>{busy ? 'Saving…' : now.length ? `Save · ${now.length} machine${now.length === 1 ? '' : 's'}` : 'Save · on no machine'}</Button>
          <p className="text-center text-sm text-slate-600">Saving as <b className="text-slate-900">{person?.name}</b></p>
        </div>
      </div>
    </div>);
}

/** the two buttons under a job card; the card itself still opens the job */
/** `enter`: only for who enters the work (the laser; the lab for an outside party's lot), never a Receive button for the admin (0157) */
export function JobFoot({ job, laser, load, enter }: { job: LaserJob; laser: Laser; load?: () => void; enter?: { href?: string; onClick?: () => void } }) {
  if (!load && !enter) return null; const on = laser.job_machines?.[job.id]?.length;
  return <div className={`grid gap-2 px-4 pb-3 ${load && enter ? 'grid-cols-2' : ''}`}>
    {load && <Button kind="secondary" full onClick={load}>{on ? 'Machines' : '+ Machine'}</Button>}
    {enter && <Button full {...enter}>Enter & send</Button>}
  </div>;
}
