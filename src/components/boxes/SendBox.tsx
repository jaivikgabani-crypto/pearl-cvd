'use client';
// "Send to Laser" / "Send to Polish" for a whole vault box (0214). The list, the total ct and what stops it are the server's
// (box_send_preview); the save is the ordinary laser / polish issue, composed on the server from what is in the box then.
import { useCallback, useEffect, useState } from 'react';
import BoxMark, { type MarkBox } from '@/components/boxes/BoxMark';
import EnteringCt from '@/components/EnteringCt';
import { PeCode } from '@/components/PeCode';
import { AimFields, aimOf, aimSaved, badAim } from '@/components/SrTarget';
import { TwoSignOff } from '@/components/SignOff';
import { Button, Sheet } from '@/components/ui';
import { type BoxSend, type Dest, DEST_NAME, planText, sendGroups, type SendGroup, type SendLot, type SendPlan, skippedText, STATUS_WORD } from '@/lib/boxSend';
import { ledgerWhen } from '@/lib/boxLedger';
import { ctValue } from '@/lib/enteringCt';
import { act } from '@/lib/floor';
import { peShown, usePeNames } from '@/lib/peNames';
import { NumField } from '@/components/ui/Field';
import { aimsFor, faceDefault, facesPieces, issueProblem, LASER_PROCESSES, needed, presetFits, presetOf, PRESETS, withNeeded } from '@/lib/laserRules';
import { uuid } from '@/lib/outbox';
import { type Side, SIDES } from '@/lib/polish';
import { useSession } from '@/lib/session';
import { pickedOr, staffFor } from '@/lib/staff';
import { supabase } from '@/lib/supabase';
import { isOwner } from '@/lib/desk';

const DESTS: Dest[] = ['laser', 'polish'];
/** who sent what of this box, read fresh after every save */
function useSends(boxId: string, on: boolean) {
  const [sends, setSends] = useState<BoxSend[]>([]);
  const load = useCallback(() => { if (on && navigator.onLine) void supabase().rpc('box_send_history', { p_box: boxId }).then(({ data }) => { if (Array.isArray(data)) setSends(data as BoxSend[]); }); }, [boxId, on]);
  useEffect(() => { load(); window.addEventListener('pearl-saved', load); return () => window.removeEventListener('pearl-saved', load); }, [load]);
  return sends;
}
const line = (s: Pick<SendGroup, 'pcs' | 'ct' | 'by' | 'to'>) => [`${s.pcs} ${s.pcs === 1 ? 'pc' : 'pcs'}`, s.ct != null && `${Number(s.ct).toFixed(2)} ct`, s.by && `by ${s.by}`, s.to && `to ${s.to}`].filter(Boolean).join(' · ');

export default function SendBox({ boxId, boxNo, open }: { boxId: string; boxNo: string; /** asked for in the address (?send=laser) */ open?: string | null }) {
  const { person, boot, can } = useSession();
  const may = !!person && (person.role === 'admin' || person.role === 'supervisor') && !isOwner(person, boot);
  const dests = may ? DESTS.filter((d) => can(d === 'laser' ? 'laser.issue' : 'polish.work')) : [];
  const [dest, setDest] = useState<Dest | null>(() => (open === 'laser' || open === 'polish' ? open : null));
  const sends = useSends(boxId, may);
  if (!may) return null;
  return (
    <>
      {sendGroups(sends).filter((s) => s.open).map((s) => (
        <p key={s.id} role="status" className="surface rounded-2xl p-3 text-sm" data-box-sent={s.dest}>
          <b className="block">Sent to {DEST_NAME[s.dest]} · {s.job_nos} · {ledgerWhen(s.sent_at)}</b>
          <span className="text-slate-700">{line(s)}{s.skipped ? ` · ${s.skipped} not sent` : ''}{s.jobs.some((j) => j.status !== 'issued') ? ' · partly back' : ''}</span>
        </p>))}
      {dests.length > 0 && <div className={`grid gap-2 ${dests.length > 1 ? 'grid-cols-2' : ''}`}>
        {dests.map((d) => <Button key={d} kind="secondary" full onClick={() => setDest(d)}>Send to {DEST_NAME[d]}</Button>)}</div>}
      {dest && dests.includes(dest) && <SendSheet key={dest} boxId={boxId} boxNo={boxNo} dest={dest} close={() => setDest(null)} />}
    </>);
}

/** the confirm sheet: box, pieces, total ct, where to; then one PIN */
function SendSheet({ boxId, boxNo, dest, close }: { boxId: string; boxNo: string; dest: Dest; close: () => void }) {
  const { boot, person } = useSession();
  const [plan, setPlan] = useState<SendPlan | null>(null); const [err, setErr] = useState(''); const [jobId] = useState(uuid);
  const [to, setTo] = useState(''); const [typed, setTyped] = useState<string | null>(null); const [notes, setNotes] = useState('');
  const [ticked, setProcs] = useState<string[]>([]); const [face, setFace] = useState<string | null>(null); const [seed, setSeed] = useState(''); const [per, setPer] = useState('');
  const [lotCt, setLotCt] = useState<Record<string, string>>({}); const [side, setSide] = useState<Side>('growth'); const [anyway, setAnyway] = useState(false); const [signing, setSigning] = useState(false);
  const load = useCallback(async () => {
    if (!navigator.onLine) return setErr('Sending a box needs internet.');
    const { data, error } = await supabase().rpc('box_send_preview', { p_box: boxId, p_dest: dest });
    if (error) setErr('Could not read the box. Check the internet and try again.'); else { setPlan(data as SendPlan); setErr(''); }
  }, [boxId, dest]);
  useEffect(() => { void load(); }, [load]);
  const lots = plan?.lots ?? []; const many = lots.length > 1; usePeNames(lots.map((l) => l.batch_no));
  if (!person) return null;
  const workers = staffFor(boot, [dest]); const taker = pickedOr(workers, to);
  const types = [...new Set(plan?.pieces.map((p) => p.type) ?? [])]; const procs = withNeeded(ticked, types); const must = needed(ticked, types);
  const avg = facesPieces(procs) ? faceDefault(plan?.pieces.map((p) => p.height) ?? []) : null; const aim = { face: face ?? (avg ? String(avg.um) : ''), seed, n: per }; const aims = aimOf(procs, aim);
  const known = plan?.ct != null && !plan.about ? String(plan.ct) : '';
  // more than one lot: one weight per lot (one job each), the total is their sum
  const lotKnown = (l: SendLot) => (l.ct != null && !l.about ? String(l.ct) : ''); const lotValue = (l: SendLot) => lotCt[l.key] ?? lotKnown(l);
  const sum = lots.every((l) => ctValue(lotValue(l)) !== null) ? String(Math.round(lots.reduce((t, l) => t + (ctValue(lotValue(l)) ?? 0), 0) * 10000) / 10000) : '';
  const ct = many ? sum : typed ?? known; const stays = plan?.skipped ?? [];
  const lotName = (l: SendLot) => (l.batch_no ? peShown(l.batch_no, { kind: 'batch' }).code : 'pieces from stock');
  const last = plan && !plan.count ? sendGroups(plan.sends).find((s) => s.open) : null;
  const stop = !plan || !plan.count || plan.blockers.length > 0;
  const go = () => {
    const bad = dest === 'laser' ? badAim(procs, aim) ?? issueProblem(procs, types, aims) : null;
    if (bad) return setErr(bad);
    if (ctValue(ct) === null) return setErr(many ? `Enter the weight of ${lotName(lots.find((l) => ctValue(lotValue(l)) === null)!)} (ct).` : 'Enter the total weight of the lot (ct).');
    if (!taker) return setErr(`Choose who takes it at ${DEST_NAME[dest]}.`);
    if (plan!.running.length && !anyway) return setErr('A run of these pieces is growing now: tick "Send anyway" first.');
    setErr(''); setSigning(true);
  };
  const send = async (signedTaker: string | null) => {
    try {
      await act('vault.send', { job_id: jobId, dest, box_id: boxId, box_no: boxNo, to_person: taker, total_ct: ctValue(ct), notes: notes.trim() || null,
        expect: plan!.pieces.map((p) => p.id), confirm_running: anyway, count: plan!.count, skipped_count: stays.length,
        ...(many ? { lot_ct: Object.fromEntries(lots.map((l) => [l.key, ctValue(lotValue(l))])) } : {}),
        ...(dest === 'laser' ? { processes: procs, taken_by: signedTaker, ...Object.fromEntries(Object.entries(aimSaved(procs, aims)).filter(([k, v]) => v != null || (k === 'sr_target_um' && aimsFor(procs).seed))) } : { side }) },
        person.id);
      close();
    } catch { await load(); } finally { setSigning(false); }   // refused: the red card says why, the list is read again
  };
  return (
    <>
      <Sheet label={`Send ${boxNo} to ${DEST_NAME[dest]}`} title={`Send ${boxNo} to ${DEST_NAME[dest]}`} sub={plan?.count ? [planText(plan), plan.ct != null && `${plan.about ? '≈ ' : ''}${Number(plan.ct).toFixed(2)} ct${plan.about ? ' about' : ''}`].filter(Boolean).join(' · ') : undefined} close={close}
        footer={<>
          {err && <p role="alert" className="text-sm font-medium text-red-700">{err}</p>}
          <Button full big onClick={go} disabled={stop}>Send {plan?.count ?? ''} {plan?.count === 1 ? 'pc' : 'pcs'} to {DEST_NAME[dest]} · PIN</Button>
        </>}>
        {!plan ? !err && <p className="text-sm text-slate-600">Reading the box…</p>
          : !plan.count ? <p role="status" className="text-sm font-medium">{last ? `${boxNo} was already sent to ${DEST_NAME[last.dest]} as ${last.job_nos} on ${ledgerWhen(last.sent_at)}. There is nothing more to send.` : stays.length ? `Nothing in ${boxNo} can go now: ${skippedText(stays).join(', ')}.` : `There is nothing in ${boxNo} to send.`}</p>
          : <>
            {plan.blockers.length > 0 && <div role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><b>The whole box cannot go yet. Take these out first:</b>
              <ul>{plan.blockers.map((b) => <li key={b.no}><PeCode no={b.no} /> · {b.why}</li>)}</ul></div>}
            {plan.running.length > 0 && <label className="flex min-h-12 items-start gap-3 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">
              <input type="checkbox" className="h-5 w-5 shrink-0" checked={anyway} onChange={(e) => setAnyway(e.target.checked)} />
              <span>A run of these pieces is growing now ({plan.running.map((b, i) => <span key={b}>{i ? ', ' : ''}<PeCode no={b} hint={{ kind: 'batch' }} /></span>)}). Send anyway</span></label>}
            {stays.length > 0 && <div role="status" aria-label="Not sent" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><b>{stays.length} {stays.length === 1 ? 'piece stays' : 'pieces stay'}, not sent:</b> {skippedText(stays).join(', ')}</div>}
            <details className="rounded-xl bg-slate-500/10 px-3"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">Pieces ({plan.count})</summary>
              <ul className="max-h-48 overflow-y-auto pb-2 text-sm" aria-label="Pieces in this send">{plan.pieces.map((p) => <li key={p.id} className="py-1"><PeCode no={p.no} />{p.height ? ` · H ${Number(p.height).toFixed(2)}` : ''}</li>)}</ul></details>
            <label className="block text-sm font-medium">Given to ({DEST_NAME[dest]})
              <select className="mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3" value={taker} onChange={(e) => setTo(e.target.value)} aria-label="Given to">
                <option value="">{workers.length ? `Choose the ${DEST_NAME[dest].toLowerCase()} person…` : `No active ${DEST_NAME[dest].toLowerCase()} person: add one in Admin → People`}</option>
                {workers.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
            {dest === 'laser' ? <>
              <div className="flex flex-col gap-2" role="group" aria-label="Process groups">{PRESETS.filter((x) => presetFits(x, types)).map((x) => { const on = presetOf(procs, types) === x.id;
                return <button key={x.id} type="button" aria-pressed={on} onClick={() => setProcs(on ? [] : x.procs)} className={`press min-h-12 rounded-xl px-4 py-2 text-left font-semibold ${on ? 'ui-picked' : 'border border-slate-200 bg-white'}`}>{[...needed(x.procs, types), x.name].join(' + ')}</button>; })}</div>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Processes">{LASER_PROCESSES.map((pr) => <button key={pr} type="button" disabled={must.includes(pr)} aria-pressed={procs.includes(pr)}
                onClick={() => setProcs((x) => (x.includes(pr) ? x.filter((y) => y !== pr) : [...x, pr]))} className={`h-11 rounded-xl px-4 font-semibold ${procs.includes(pr) ? 'ui-picked' : 'border border-slate-200 bg-white'}`}>{pr}</button>)}</div>
              <AimFields procs={procs} v={aim} set={(x) => { if (x.face !== undefined) setFace(x.face); if (x.seed !== undefined) setSeed(x.seed); if (x.n !== undefined) setPer(x.n); }} />
            </> : <div className="grid grid-cols-3 gap-2" role="group" aria-label="Side for the whole job">{SIDES.map((s) => (
              <button key={s.v} type="button" aria-pressed={side === s.v} onClick={() => setSide(s.v)} className={`min-h-16 rounded-2xl border p-2 text-left ${side === s.v ? 'ui-picked' : 'border-slate-200 bg-white'}`}>
                <span className="block font-semibold leading-tight">{s.label}</span><span className="text-[11px] leading-tight opacity-75">{s.hint}</span></button>))}</div>}
            {many ? <div className="space-y-2" role="group" aria-label="Weight of each lot">
              <p className="text-sm font-semibold">{lots.length} lots, one {DEST_NAME[dest].toLowerCase()} job each. Weight of each lot:</p>
              {lots.map((l) => <div key={l.key}><p className="mb-1 text-sm">{l.batch_no ? <PeCode no={l.batch_no} hint={{ kind: 'batch' }} /> : 'From stock'} · {l.pcs} {l.pcs === 1 ? 'pc' : 'pcs'}</p>
                <NumField label={`Weight of ${lotName(l)} (ct)`} aria-label={`Weight of ${lotName(l)} (ct)`} unit="ct" value={lotValue(l)} onChange={(v) => setLotCt((x) => ({ ...x, [l.key]: v }))} error={lotValue(l) && ctValue(lotValue(l)) === null ? 'Enter a weight above 0' : null} />
                {l.about && l.ct != null && <p className="mt-1 text-sm text-amber-900">About {Number(l.ct).toFixed(2)} ct by calculation: weigh it</p>}</div>)}
              <p className="text-sm font-semibold tabular-nums">Total: {sum ? `${Number(sum).toFixed(2)} ct` : 'enter every lot'}</p>
            </div> : <EnteringCt label="Total weight (ct)" value={ct} known={known} onChange={setTyped} />}
            <input className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3" placeholder="Note (optional)" aria-label="Note" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </>}
      </Sheet>
      {signing && <TwoSignOff first={{ title: `Taken by (${DEST_NAME[dest].toLowerCase()})`, signer: taker, allowedRoles: [dest] }} second={{ title: 'Handed over by (lab)' }}
        onCancel={() => setSigning(false)} onSigned={async (a) => send(a?.id ?? taker)} />}
    </>);
}

/** the box's own history of whole-box sends, above its ledger */
export function BoxSends({ boxId }: { boxId: string }) {
  const { person, boot } = useSession();
  const sends = useSends(boxId, !!person && (person.role === 'admin' || person.role === 'supervisor' || isOwner(person, boot)));
  if (!sends.length) return null;
  return (
    <section aria-label="Whole box sent" className="space-y-2">
      <h2 className="text-[15px] font-semibold text-slate-700">Whole box sent</h2>
      <ul className="surface divide-y divide-slate-200 rounded-2xl">{sendGroups(sends).map((g) => (
        <li key={g.id} className="px-4 py-3 text-sm">
          <p className="font-semibold">To {DEST_NAME[g.dest]} · {g.job_nos} <span className="text-xs text-slate-500">{g.box_no}</span></p>
          <p className="text-xs tabular-nums text-slate-600">{ledgerWhen(g.sent_at)}</p>
          <p className="text-slate-700">{line(g)}{g.skipped ? ` · ${g.skipped} not sent` : ''}</p>
          {g.jobs.map((j) => <details key={j.id}><summary className="flex min-h-11 cursor-pointer items-center text-xs font-semibold">{j.job_no} · {STATUS_WORD[j.status]} · {j.pcs} {j.pcs === 1 ? 'pc' : 'pcs'}{j.batch_no ? <> · <PeCode no={j.batch_no} hint={{ kind: 'batch' }} /></> : null}</summary>
            <ul>{j.pieces.map((p) => <li key={p.id}><PeCode no={p.no} /></li>)}</ul></details>)}
        </li>))}</ul>
    </section>);
}

/** on a batch page: the vault boxes that hold pieces of this run, each with its whole-box send */
export function BatchBoxes({ batchId }: { batchId: string }) {
  const { person, boot, can } = useSession();
  const may = !!person && (person.role === 'admin' || person.role === 'supervisor') && !isOwner(person, boot);
  const [list, setList] = useState<(MarkBox & { id: string; pcs: number })[]>([]);
  useEffect(() => { let live = true; if (may && navigator.onLine) void supabase().rpc('box_send_boxes', { p_batch: batchId }).then(({ data }) => { if (live && Array.isArray(data)) setList(data); }); return () => { live = false; }; }, [batchId, may]);
  if (!may || !list.length) return null;
  return (
    <section aria-label="In boxes" className="surface space-y-3 rounded-2xl p-4">
      <h2 className="font-semibold">In boxes · send a whole box</h2>
      {list.map((b) => (
        <div key={b.id} className="space-y-2">
          <p className="flex flex-wrap items-center gap-2 text-sm"><BoxMark b={b} />{b.pcs} {b.pcs === 1 ? 'pc' : 'pcs'} of this batch</p>
          <div className="grid grid-cols-2 gap-2">
            {can('laser.issue') && <Button kind="secondary" full href={`/boxes?box=${b.id}&send=laser`} ariaLabel={`Send ${b.box_no} to Laser`}>Send to Laser</Button>}
            {can('polish.work') && <Button kind="secondary" full href={`/boxes?box=${b.id}&send=polish`} ariaLabel={`Send ${b.box_no} to Polish`}>Send to Polish</Button>}
          </div>
        </div>))}
    </section>);
}
