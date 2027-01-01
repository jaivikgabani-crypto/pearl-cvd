'use client';
// One polish job (owner 23-12-2026, 0159). Only the polish operator enters its work here and sends it to the Lab Office Vault (Send.tsx).
// Everybody else reads it: where it is, the pieces with heights and ct, the challan; Admin and Shift Incharge can cancel it.
import { polishLot, useLotTexts } from '@/components/LotTitle';
import { useState } from 'react';
import AdminEntry from '@/components/AdminEntry';
import JobEdit from '@/components/JobEdit';
import { PeCode } from '@/components/PeCode';
import Passes from '@/components/Passes';
import RosterPicker from '@/components/RosterPicker';
import { usePinGate } from '@/components/SignOff';
import { JobPackets } from '@/components/PacketCard';
import type { Sent } from '@/components/SentLot';
import PolishSend from '@/components/polish/Send';
import IncomingWave from '@/components/polish/Incoming';
import Waves from '@/components/polish/Waves';
import { isOwner, mayAct } from '@/lib/desk';
import { act } from '@/lib/floor';
import { useSizes } from '@/lib/pieceSizes';
import { useHandovers } from '@/lib/handover';
import { type PolishJob, sideLabel, usePolish } from '@/lib/polish';
import { type HRange, jobHeights } from '@/lib/polishSend';
import { mayTakeOff, progressText, waveOf } from '@/lib/polishWaves';
import { useSession } from '@/lib/session';

const when = (s: string) => new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const mm = (v: number | null | undefined) => (v == null ? '—' : Number(v).toFixed(3)); const ct = (v: number | null | undefined) => (v == null ? '—' : `${Number(v).toFixed(3)} ct`);
const avg = (r: HRange | null) => (r ? `avg ${r.avg.toFixed(3)} mm${r.max - r.min > 0.0005 ? ` (${r.min.toFixed(2)}–${r.max.toFixed(2)})` : ''}` : '—');

function JobView({ job, status }: { job: PolishJob; status: string }) {
  const wave = waveOf(job.waves); const h = jobHeights(job); const back = job.status === 'received'; const each = job.pieces.some((x) => x.weight != null);
  const cols = back ? 'grid-cols-[1.8rem_1fr_3.6rem_3.6rem]' : each ? 'grid-cols-[1.8rem_1fr_3.6rem_5rem]' : 'grid-cols-[1.8rem_1fr_3.6rem]';
  const row = (k: string, v: React.ReactNode) => <div className="flex justify-between gap-3"><dt className="shrink-0 text-slate-600">{k}</dt><dd className="text-right font-semibold tabular-nums">{v}</dd></div>;
  return (
    <>
      <dl className="space-y-1 rounded-2xl bg-white p-4 text-sm shadow-sm" aria-label="Polish job">
        {row('Status', status)}{row('Operator', job.to ?? '—')}{row('Side', job.sides_text)}{job.notes && row('Remarks', job.notes)}{job.by && row('Issued by', job.by)}{job.rework && row('Again, because', job.rework.why)}{job.part_of && row('Part of', job.part_of)}{row('Sent to polish', when(job.issued_at))}{back && job.received_at && row('Sent back', when(job.received_at))}
        {row('Pieces', job.pieces.length)}{row('Ct to polish', job.weight_in == null ? 'not weighed' : ct(job.weight_in))}{job.weight_out != null && row('Ct after polish', ct(job.weight_out))}
        {row(back ? 'Initial H' : 'Height', avg(h.before))}{back && row('Post-polish H', avg(h.after))}
      </dl>
      <section className="rounded-2xl bg-white p-4 shadow-sm" aria-label="Pieces">
        <div className={`grid ${cols} gap-2 pb-1 text-xs font-medium text-slate-600`}><span>Pc</span><span>Piece</span><span className="text-right">{back ? 'Initial' : 'H mm'}</span>{back ? <span className="text-right">After</span> : each && <span className="text-right">Ct</span>}</div>
        <ul className="divide-y divide-slate-100">{job.pieces.map((x) => (
          <li key={x.cell_no} className={`grid ${cols} items-center gap-2 py-2 text-sm`}><span className="font-semibold">{x.cell_no}{wave.has(x.piece_id ?? '') && <span className="block text-[10px] text-slate-500">W{wave.get(x.piece_id!)}</span>}</span>
            <span className="min-w-0"><span className="block font-semibold"><PeCode no={x.no} /></span>{(x.side !== job.side || x.held) && <span className="block text-slate-600">{x.held ? `on hold · ${x.reason ?? ''}` : sideLabel(x.side)}</span>}</span>
            <span className="text-right tabular-nums">{mm(x.pre ?? x.before)}</span>{back ? <span className="text-right font-semibold tabular-nums">{mm(x.after)}</span> : each && <span className="text-right tabular-nums">{x.weight == null ? '—' : Number(x.weight).toFixed(3)}</span>}</li>))}</ul>
      </section>
    </>);
}

export default function PolishReceive({ job, done, onSent }: { job: PolishJob; done: () => void; onSent: (s: Sent) => void }) {
  const [name] = useLotTexts([polishLot(job)]); const { board } = usePolish(); const ghantis = board?.ghantis ?? []; const on = board?.extra?.[job.id]?.ghanti ?? null; const [pickOn, setPickOn] = useState(false);
  const { person, boot, can } = useSession(); const { gate, pinEl } = usePinGate();
  const [asking, setAsking] = useState(false); const [why, setWhy] = useState(''); const [reason, setReason] = useState('');
  const [wave, setWave] = useState<number | null>(null);   // the wave being taken off; null = the whole job (0203)
  // not yet confirmed by the polish person on their phone (owner 11-12-2026): nothing can be entered before that
  const { waiting, handovers } = useHandovers(); const w = waiting(job.id);
  const progress = progressText(job.source, job.waves);
  const sizes = useSizes(pickOn ? job.pieces : []);
  if (!person) return null;
  const owner = isOwner(person, boot); const may = (k: string) => mayAct(person.role, owner, k) && can(k);
  const open = job.status === 'issued'; const ready = open && !w && !job.pending && may('polish.work');
  const op = person.role === 'polish'; const plainAdmin = person.role === 'admin' && !owner;
  const enter = ready && (op || (plainAdmin && !!reason));
  const back = handovers?.pending.find((x) => x.kind === 'polish_return' && x.polish_send?.job_id === job.id);
  const status = w ? `Waiting for ${w.to ?? 'polish'} to accept` : job.pending ? 'Being saved' : open ? 'At polish' : back?.status === 'rejected' ? 'Turned back to polish' : back ? `Waiting for ${back.to ?? 'Lab Office'} to accept` : 'Back in the lab';
  return (
    <div className="space-y-4">
      {w && <p role="status" className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">{op ? <><b>Accept this lot first</b> (on top of Polish). You can enter the work after that.</> : <><b>Waiting for {w.to ?? 'the polish person'} to accept</b> on their phone. The work can be entered after that.</>}</p>}
      {!job.pending && !job.id.includes(':') && <JobPackets job={job.id} />}
      {open && !job.pending && <IncomingWave job={job} />}
      {(progress || (job.waves?.length ?? 0) > 1 || job.follows || job.followed_by || job.joins) && <section className="space-y-1 rounded-2xl bg-white p-3 text-sm shadow-sm" aria-label="Waves from the laser">
        {progress && <p className="font-semibold tabular-nums" data-progress>{progress}</p>}
        {(job.waves?.length ?? 0) > 1 && <Waves waves={job.waves!} detail />}
        {job.joins && <p>Joins <b>{job.joins}</b> when accepted.</p>}
        {job.follows && <p>Follow-up of <b>{job.follows}</b>: that one had gone back already.</p>}
        {job.followed_by && <p>The rest of the batch came later: <b>{job.followed_by}</b>.</p>}
      </section>}
      {enter && reason && <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900"><b>Entered by the admin for polish.</b> Reason: {reason}</p>}
      {ready && ghantis.length > 0 && <section aria-label="Ghanti" className="space-y-2">
        <button type="button" aria-expanded={pickOn} onClick={() => setPickOn(!pickOn)} className="flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl bg-white px-4 text-left shadow-sm"><span>Ghanti <b>{on ?? 'not chosen yet'}</b></span><span className="text-sm font-semibold text-slate-900">{pickOn ? 'Close' : on ? 'Change' : 'Choose'}</span></button>
        {pickOn && <RosterPicker label="Ghanti" list={ghantis} procs={[...new Set(job.pieces.map((p) => (p.type === 'seed' ? 'Seed' : 'Block')))]} sizes={sizes} value={ghantis.find((g) => g.code === on)?.id ?? ''}
          onChange={(id) => { const g = ghantis.find((x) => x.id === id); void act('polish.ghanti', { job_id: job.id, ghanti_id: id || null, code: g?.code ?? null }, person.id).catch(() => {}); setPickOn(false); }} />}
      </section>}
      {enter ? <PolishSend job={job} reason={reason || undefined} onSent={onSent} /> : <>
        {open && !w && !op && <p className="rounded-2xl bg-slate-500/10 p-3 text-sm text-slate-900"><b>With polish.</b> The polish operator enters the heights and ct and sends it to the Lab Office Vault.</p>}
        <JobView job={job} status={status} /></>}
      {!job.pending && <Passes type="polish_job" id={job.id} but={open ? job.id : undefined} folded title={open ? 'Earlier passes of this lot' : 'All passes of this lot'} />}
      {enter && job.notes && <p className="rounded-2xl bg-slate-500/10 p-3 text-sm text-slate-900"><b>Remarks:</b> {job.notes}</p>}
      {open && !job.pending && <JobEdit job={{ dept: 'polish', id: job.id, side: job.side, notes: job.notes }} title={name} />}
      {open && may('polish.supervise') && !op && !job.pending && (
        <section className="rounded-2xl bg-white p-4 shadow-sm">
          {!asking ? <div className="space-y-2">
            {job.waves?.filter(mayTakeOff).map((w) => <button key={w.no} onClick={() => { setWave(w.no); setAsking(true); }} className="h-12 w-full rounded-xl border border-red-300 font-semibold text-red-700">Take off wave {w.no} · {w.pcs} pcs (sent by mistake)…</button>)}
            <button onClick={() => { setWave(null); setAsking(true); }} className="h-12 w-full rounded-xl border border-red-300 font-semibold text-red-700">Cancel this job (sent by mistake)…</button></div> : (
            <div className="space-y-2">
              <p className="text-sm text-slate-600">{wave ? `Only the pieces of wave ${wave} leave this card; the others stay with everything typed for them. ` : ''}The pieces were not polished. Stock pieces go back to stock; batch pieces are back in the lab.</p>
              <input autoFocus aria-label="Cancel reason" value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Why? e.g. wrong piece" className="h-12 w-full rounded-xl border border-slate-300 px-3" />
              <div className="flex gap-2">
                <button disabled={!why.trim()} onClick={() => gate(wave ? `Take wave ${wave} off ${name}` : `Cancel ${name}`, async () => { await act('polish.cancel', { job_id: job.id, job_no: job.job_no, batch_id: job.batch_id, reason: why.trim(), ...(wave ? { wave } : {}) }, person.id); done(); })}
                  className="h-12 flex-1 rounded-xl bg-red-600 font-semibold text-white disabled:opacity-40">{wave ? `Take off wave ${wave}` : 'Cancel job'} · PIN</button>
                <button onClick={() => { setAsking(false); setWhy(''); }} className="h-12 flex-1 rounded-xl border border-slate-300 font-semibold">Keep it</button>
              </div>
            </div>)}
        </section>)}
      {plainAdmin && ready && !reason && <AdminEntry who="polish" link="Polish cannot enter it? Admin entry" onReason={(r) => { setReason(r); window.scrollTo({ top: 0 }); }} />}
      {pinEl}
    </div>);
}
