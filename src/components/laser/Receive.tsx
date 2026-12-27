'use client';
// One laser job (owner 23-12-2026, 0157). The laser enters its work here and sends it out (Send.tsx); Admin and Shift Incharge look,
// print the challan, cancel, and send unused stock back to the vault; the machines are the laser's too (0159).
import { peShown } from '@/lib/peNames';
import { PeCode } from '@/components/PeCode';
import LotTitle, { laserLot, useLotTexts } from '@/components/LotTitle';
import { Button } from '@/components/ui';
import Link from 'next/link';
import { ResultFigure } from '@/components/ResultThumb';
import { useState } from 'react';
import { JobPackets } from '@/components/PacketCard';
import Passes from '@/components/Passes';
import Send, { type LaserDraft } from '@/components/laser/Send';
import type { Sent } from '@/components/SentLot';
import { lotsOf } from '@/lib/laserLot';
import { useServerDraft } from '@/lib/serverDraft';
import JobEdit from '@/components/JobEdit';
import OpenJobCard, { IssuedWork } from '@/components/OpenJobCard';
import { usePinGate } from '@/components/SignOff';
import { act } from '@/lib/floor';
import { isOwner, mayAct } from '@/lib/desk';
import { useHandovers } from '@/lib/handover';
import { refreshLaser, machineLabel, type Laser, type LaserInput, type LaserJob, piecesText } from '@/lib/laser';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';

const OP = { facing: 'Facing', pkt: 'Cutting / PKT' } as const;

/** the lots of the job and the form of the one picked; the typed work of the whole job is one draft on the server (0179) */
function LaserWork({ job, laser, lots, lot, pick, onSent, reason }: { job: LaserJob; laser: Laser; lots: LaserInput[][]; lot: LaserInput[] | null; pick: (id: string) => void; onSent: (s: Sent) => void; reason?: string }) {
  const d = useServerDraft<LaserDraft>('laser', job.id, {});
  if (lot) return <Send key={lot[0].id} job={job} laser={laser} pieces={lot} d={d} onSent={onSent} reason={reason} />;
  return <>{lots.map((l) => { const part = l[0].piece_type !== 'chocolate' && !!l[0].part_of; return (
    <button key={l[0].id} onClick={() => { pick(l[0].id); window.scrollTo({ top: 0 }); }} className="press flex min-h-16 w-full items-center justify-between gap-3 rounded-2xl border-2 border-sky-200 bg-sky-50 p-3 text-left text-slate-900">
      <span className="min-w-0"><span className="block font-semibold">{l[0].piece_type === 'chocolate' ? <PeCode no={l[0].piece_no} hint={l[0]} /> : part ? 'Rest of the chocolate' : 'Loose pieces'} · {piecesText(l)}</span><span className="block text-sm text-slate-600">{part ? 'The first part was sent already' : 'Its own group photo and destination'}</span></span><span aria-hidden>→</span></button>); })}</>;
}

export default function Receive({ job, laser, done, onSent }: { job: LaserJob; laser: Laser; done: () => void; onSent: (s: Sent) => void }) {
  const { person } = useSession();
  const pending = job.inputs.filter((i) => i.status === 'pending');
  // a lot = one chocolate, what is left of one, or the loose pieces together (each lot has its own group photo and confirmation, 0157, 0179)
  const lots = lotsOf(pending);
  const [pick, setPick] = useState<string | null>(null); const lot = lots.length === 1 ? lots[0] : lots.find((l) => l[0].id === pick) ?? null;
  const [cancel, setCancel] = useState(''); const [askCancel, setAskCancel] = useState(false);
  const { gate, pinEl } = usePinGate();
  // not yet confirmed by the laser person on their phone (owner 11-12-2026): nothing can come back before that
  const [name] = useLotTexts([laserLot(job)]);
  const { waiting } = useHandovers(); const w = waiting(job.id);
  // the owner only looks, also when a job is opened by its link (22-12-2026)
  const { can: canP, boot } = useSession(); const can = (k: string) => mayAct(person?.role, isOwner(person, boot), k) && canP(k); const isSup = !!person && can('laser.supervise');
  // laser busy (owner 19-12-2026, 0132): unused pieces wait in the Lab Office Vault ("Reserved for Laser"); the job stays open
  const vault = laser.vault?.[job.id]; const inVault = (vault?.in_vault ?? 0) > 0; const vaultWait = (vault?.pending ?? 0) > 0;
  const ready = !w && !inVault && !vaultWait;
  // owner 23-12-2026: ONLY the laser enters its work and sends it. An outside party's lot is taken in by the lab; an admin can enter one for the laser with a reason (logged)
  const op = person?.role === 'laser'; const plainAdmin = person?.role === 'admin' && !isOwner(person, boot);
  const [ask, setAsk] = useState(false); const [why, setWhy] = useState(''); const [reason, setReason] = useState('');
  const enter = ready && can('laser.receive') && (op || job.outside || (plainAdmin && !!reason));
  return (
    <main className="mx-auto w-full max-w-2xl space-y-4 px-4 pb-6 pt-4">
      <div className="flex items-center gap-3">
        <button onClick={() => (pick && lots.length > 1 ? setPick(null) : done())} className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl text-slate-600 hover:bg-slate-100" aria-label="Back">←</button>
        <div><h1 className="text-2xl font-bold tracking-tight [&_.text-slate-500]:text-slate-600"><LotTitle lot={laserLot(job)} /></h1>
          <p className="text-sm text-slate-600">{enter ? 'Enter work & send' : 'At the laser'} · {job.to}{job.outside ? ' (outside party)' : ''}{laser.job_machines?.[job.id]?.length ? ` · on ${machineLabel(laser.job_machines[job.id])}` : ''} · {piecesText(pending)}{job.job_no ? ` · ${job.job_no}` : ''}</p></div>
        <Link href={`/challan?type=laser&ids=${job.id}&back=/laser`} className="press ml-auto shrink-0 rounded-xl bg-white px-3 py-2 text-sm font-semibold text-sky-700 shadow-sm ring-1 ring-slate-900/5">Challan</Link>
      </div>
      {/* the cycle result photo of the lot issued to the laser, right on the job (owner 20-12-2026) */}
      {[...new Set(job.inputs.filter((i) => i.piece_type === 'chocolate').map((i) => i.piece_id))].slice(0, 3).map((id) =>
        <ResultFigure key={id} kind="chocolate" id={id} label={peShown(job.inputs.find((i) => i.piece_id === id)?.piece_no ?? 'Chocolate').code} />)}
      <IssuedWork processes={job.processes?.length ? job.processes : [OP[job.operation]]} target={job.target_um ?? job.sr_target_um} slices={job.slices_per} />
      {!job.pending && <JobPackets job={job.id} />}
      <OpenJobCard rows j={{ dept: 'laser', ...job, machines: laser.job_machines?.[job.id] ?? [], accepted: laser.accepted?.[job.id] ?? null }} />
      {w ? <p role="status" className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">{w.status === 'rejected' ? <><b>Not accepted by the laser.</b> The sender has it back to send again or recall.</> : <><b>Waiting for the laser to accept.</b> Any laser operator can accept it with their PIN. The work can be entered after that.</>}</p>
        : vaultWait ? <p role="status" className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900"><b>Waiting for Lab Office approval</b> of {vault!.pending} unused pc{vault!.pending === 1 ? '' : 's'} sent back to the vault.</p>
        : inVault ? <div className="grid gap-2 rounded-2xl bg-sky-50 p-3 text-sm text-sky-900"><p><b>{vault!.in_vault} pc{vault!.in_vault === 1 ? '' : 's'} in the Lab Office Vault</b> (reserved for this job). Take them back when a machine is free.</p>
            {can('laser.receive') && <button className="press h-12 rounded-xl bg-sky-700 font-semibold text-white" onClick={() => gate('Withdraw from Lab Office Vault', async () => {
              await act('laser.vault_withdraw', { job_id: job.id, job_no: job.job_no }, person!.id); void refreshLaser(true); })}>Withdraw from vault · Laser PIN</button>}</div>
        : !enter && <p className="rounded-2xl bg-sky-50 p-3 text-sm text-sky-900"><b>With the laser.</b> The laser enters the work and sends it; it then comes to Polish or the Lab Office Vault to accept.</p>}
      {enter && reason && <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900"><b>Entered by the admin for the laser.</b> Reason: {reason}</p>}
      {enter && <LaserWork job={job} laser={laser} lots={lots} lot={lot} pick={setPick} onSent={onSent} reason={reason || undefined} />}
      {!job.pending && <Passes type="laser_job" id={job.id} but={job.id} folded title="Earlier passes of this lot" />}
      {ready && can('laser.receive') && pending.length > 0 && (
        <button className="min-h-12 w-full px-3 py-2 rounded-xl border border-slate-300 font-medium text-slate-700" onClick={() => gate('Return unused stock to Lab Office', async () => {
          await act('laser.vault_return', { id: uuid(), job_id: job.id, job_no: job.job_no, to_person: laser.vault_admins?.[0]?.id ?? null }, person!.id); void refreshLaser(true); })}>
          Return unused stock to Lab Office{laser.vault_admins?.[0] ? ` · ${laser.vault_admins[0].name} approves` : ''}</button>)}
      {!job.pending && pending.length > 0 && <JobEdit job={{ dept: 'laser', ...job }} title={name} />}
      {isSup && pending.length > 0 && (askCancel
        ? <div className="flex gap-2"><input className="h-12 flex-1 rounded-xl border border-red-300 px-3" placeholder="Why cancel?" value={cancel} onChange={(e) => setCancel(e.target.value)} />
            <button disabled={!cancel.trim()} className="h-12 rounded-xl bg-red-600 px-4 font-semibold text-white disabled:opacity-40"
              onClick={() => gate(`Cancel ${name}`, async () => { await act('laser.cancel', { job_id: job.id, reason: cancel.trim() }, person!.id); done(); })}>Cancel job</button></div>
        : <button onClick={() => setAskCancel(true)} className="h-12 w-full rounded-xl border border-red-300 text-red-700">Cancel pending pieces (supervisor)</button>)}
      {plainAdmin && ready && !job.outside && !reason && (ask
        ? <div className="space-y-2 rounded-2xl bg-white p-4 shadow-sm"><label className="block text-sm font-medium" htmlFor="laser-why">Why can the laser not enter it?</label>
            <input id="laser-why" value={why} onChange={(e) => setWhy(e.target.value)} maxLength={140} placeholder="e.g. laser phone broken" className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3" />
            <div className="grid grid-cols-2 gap-2"><Button kind="secondary" onClick={() => setAsk(false)}>Back</Button><Button disabled={!why.trim()} onClick={() => { setReason(why.trim()); setAsk(false); window.scrollTo({ top: 0 }); }}>Enter for the laser</Button></div></div>
        : <button onClick={() => setAsk(true)} className="min-h-11 w-full text-sm font-medium text-slate-600 underline">Laser cannot enter it? Admin entry</button>)}
      {pinEl}
    </main>
  );
}
