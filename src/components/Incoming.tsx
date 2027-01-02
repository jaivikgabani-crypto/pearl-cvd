'use client';
// Two-stage handover (owner 19-12-2026, 0132): "Incoming — confirm receipt" at the top of the receiver's desk (/, /laser, /polish) and on
// /receive. The receiver checks the pieces and carats, then Accept with PIN, or Reject / Mismatch with a 1-line reason (stock back to the
// sender). The sender sees "Waiting for <receiver> approval" with Recall; a rejected return can be resent. A plain admin (never the owner)
// can accept for a missing receiver with the Admin PIN + reason (logged in admin_overrides for the owner).
import { PeCode } from '@/components/PeCode';
import LotCard, { CardPill } from '@/components/LotCard';
import { handLot, useLotTexts } from '@/components/LotTitle';
import AfterLab from '@/components/AfterLab';
import Passes from '@/components/Passes';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import RouteLine from '@/components/RouteLine';
import type { ScanReply } from '@/components/ScanChoice';
import ScanField from '@/components/ScanField';
import { facedBy } from '@/lib/laserRules';
import { sideChips } from '@/lib/lotCard';
import { handStats } from '@/lib/lotFacts';
import { usePeNames } from '@/lib/peNames';
import { handRoute, routeText } from '@/lib/route';
import { infoOf } from '@/lib/scanAsk';
import { findHandovers, readScan } from '@/lib/scanResolve';
import type { ScanHit } from '@/lib/scanRoute';
import { normalizeScan } from '@/lib/shortcode';
import { supabase } from '@/lib/supabase';
import { useNumKeys } from '@/lib/numkeys';
import { Button } from '@/components/ui';
import { usePinGate } from '@/components/SignOff';
import Approve from '@/components/laser/Approve';
import LotFacts from '@/components/laser/LotFacts';
import { IssuedWork, SrBig } from '@/components/OpenJobCard';
import { PacketCards } from '@/components/PacketCard';
import Resend from '@/components/laser/Resend';
import AdminEntry from '@/components/AdminEntry';
import PolishFacts from '@/components/polish/PolishFacts';
import PolishResend from '@/components/polish/Resend';
import { MachinePick, pickFacts } from '@/components/laser/MachineSheet';
import { isOwner } from '@/lib/desk';
import { act } from '@/lib/floor';
import { type Handover, type HandoverKind, type HandoverPiece, KIND_LABEL, ofKinds, recallable, refreshHandovers, useHandovers, waitsFor } from '@/lib/handover';
import { lotOf, lotRef } from '@/lib/lot';
import { piecesText, useLaser } from '@/lib/laser';
import { returnAvgHeight } from '@/lib/polishReturn';
import { usePolish } from '@/lib/polish';
import { poll } from '@/lib/shared';
import { useSession } from '@/lib/session';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const pcs = (n: number) => `${n} ${n === 1 ? 'pc' : 'pcs'}`;
/** "1 choc (32 pcs)", not "1 pc" (owner 23-12-2026) */
const countText = (h: Handover) => (h.pieces?.some((x) => x.type === 'chocolate') ? piecesText(h.pieces) : pcs(h.count ?? h.pieces?.length ?? 0));
const ct = (v: number | null | undefined) => (v == null ? null : `${Number(v).toFixed(2)} ct`);
const size = (x: HandoverPiece) => (x.length && x.width ? `${x.length} × ${x.width}${x.height ? ` × ${x.height}` : ''} mm` : x.height ? `H ${x.height} mm` : null);
const TYPE: Record<HandoverPiece['type'], string> = { chocolate: 'Chocolate', block: 'Block', seed: 'Seed' };
/** "1 chocolate · 44.40 ct" — the amount the receiver says they have */
export const amount = (h: Handover) => [countText(h), ct(h.total_ct)].filter(Boolean).join(' · ');

// one row per piece: what the receiver checks against what is in their hand (owner 11-12-2026)
function PieceRow({ x, together }: { x: HandoverPiece; /** weighed as one lot: no ct per piece to show */ together?: boolean }) {
  return (
    <li className="flex items-start justify-between gap-3 py-2">
      <div className="min-w-0">
        <div className="font-semibold"><PeCode no={x.no} hint={{ machine: x.machine, run: x.run }} /></div>
        <div className="text-sm text-slate-600">{[TYPE[x.type], x.inside ? `${x.inside} pcs inside` : null, x.cell_no ? `cell ${x.cell_no}` : null, x.before && x.height ? `H ${x.before} → ${x.height} mm` : size(x), x.batch_no ? `batch ${x.batch_no}` : null].filter(Boolean).join(' · ')}</div>
      </div>
      <div className="shrink-0 text-right font-semibold tabular-nums">{ct(x.weight) ?? (together ? null : <span className="text-sm font-normal text-slate-500">not weighed</span>)}</div>
    </li>);
}

/** what came back from laser or polish: when only some came, how many stay there, and the new packet's label stands out */
function SentPackets({ h }: { h: Handover }) {
  const { board } = usePolish(); const { laser } = useLaser();
  let job = h.ref_no ?? null; let stay: string | null = null;
  if (h.kind === 'polish_return') {
    const jobs = [...(board?.open ?? []), ...(board?.recent ?? [])]; const of = jobs.find((j) => j.id === h.job_id)?.part_of; const left = of ? board?.open.find((j) => j.job_no === of && j.id !== h.job_id) : null;
    if (of) job = of; if (left?.pieces.length) stay = `${pcs(left.pieces.length)} stay at polish on ${of}`;
  } else {
    const open = laser?.pending.find((j) => j.id === h.job_id)?.inputs.filter((i) => i.status === 'pending') ?? [];
    if (open.length) stay = `${piecesText(open)} stay at the laser on ${job ?? 'this job'}`;
  }
  return <div className="space-y-2">{stay && <p className="text-sm font-semibold text-slate-900">Only a part came: {stay}.</p>}<PacketCards list={h.packets} job={job} strong={!!stay} /></div>;
}

export function HandoverItem({ h, children, open: opened = true, found, waits }: { h: Handover; children?: React.ReactNode; open?: boolean; /** its label was scanned: opened and marked */ found?: boolean; /** said instead of the usual "Waiting for …" */ waits?: string }) {
  const open = opened || !!found;
  // a lot sent by the laser: each piece says height before → after, on the polish card too (0157)
  const p = (h.pieces ?? []).map((x) => { const s = h.send?.items.find((y) => !y.rest && y.no === x.no); return s ? { ...x, before: x.before ?? s.before, height: s.after ?? x.height } : x; });
  const polish = h.kind === 'polish' || h.kind === 'polish_return';
  const ready = h.mine && h.kind === 'polish' && !h.gate && h.status !== 'rejected';
  const head = h.status === 'rejected' ? `Turned back by ${h.by ?? h.to ?? '?'}` : h.mine ? (h.gate ? (h.to_me === false && h.to ? `Sent to ${h.to} · you may approve it too` : 'Your approval') : h.polish_send ? null : h.to_me === false && h.to ? `Issued to ${h.to}` : ready ? 'Ready to receive' : null) : waits ?? `Waiting for ${waitsFor(h)} approval`;
  return (
    <div id={`hand-${h.id}`} data-found={found || undefined} className={`scroll-mt-24 rounded-2xl ${found ? 'ring-4 ring-slate-900' : ''}`}>
      {found && <p className="px-5 py-2 text-sm font-semibold text-slate-900" role="status">This is the scanned lot. Check it, then sign.</p>}
      {/* pieces, ct and height are the three numbers of the card (24-12-2026, was a "Total" line under the pieces) */}
      <LotCard byPiece={polish} lot={handLot(h)} stats={handStats(h, p)} age={{ h: null, text: `Sent ${when(h.sent_at)}` }} refNo={lotRef(h.gate ? 'To polish: approval' : KIND_LABEL[h.kind] ?? h.kind, h.ref_no)}
        chips={[facedBy(h.send?.processes) && 'Faced', ...(polish ? sideChips(h.what).map((x) => x[0].toUpperCase() + x.slice(1)) : [])]}
        pills={head && <CardPill tone={h.status === 'rejected' ? 'no' : ready && h.to_me !== false ? 'ok' : 'wait'}>{head}</CardPill>}>
      {/* every card says the way in full (owner 23-12-2026); was only the lot polish sent (0159) */}
      <RouteLine r={handRoute(h)} />
      {h.status === 'rejected' && h.reason && <div className="text-sm font-medium text-red-700">Reason: {h.reason}</div>}
      {h.kind === 'laser' && (h.target_um || h.slices_per) ? <div className="mt-2"><IssuedWork job={{ ...h, processes: h.what?.split(', ') }} /></div> : !!h.sr_target_um && <div className="mt-2"><SrBig um={h.sr_target_um} /></div>}
      {!!h.packets?.length && <div className="mt-2">{h.kind === 'polish_return' || h.kind === 'laser_return' ? <SentPackets h={h} /> : <PacketCards list={h.packets} />}</div>}
      {h.note && <div className="mt-2 break-words rounded-xl bg-slate-500/10 p-3 text-sm text-slate-900"><b>Remarks:</b> {h.note}</div>}
      {h.send && <LotFacts send={h.send} />}
      {h.polish_send && <PolishFacts h={h} />}
      {open && p.length > 0 && !(h.gate && h.mine) && <ul className="mt-2 divide-y divide-slate-100 border-y border-slate-100" aria-label="Pieces">{p.map((x, k) => <PieceRow key={`${x.no}-${k}`} x={x} together={!!h.polish_send} />)}</ul>}
      {children}
    </LotCard></div>);
}

/** 1-line reason box + confirm button (Reject / Mismatch, Admin override) */
function ReasonBox({ id, label, placeholder, button, danger, onBack, onGo }: { id: string; label: string; placeholder: string; button: string; danger?: boolean;
  onBack: () => void; onGo: (why: string) => void }) {
  const [why, setWhy] = useState('');
  return (
    <div className="mt-3 grid gap-2">
      <label className="text-sm font-medium" htmlFor={id}>{label}</label>
      <input id={id} value={why} onChange={(e) => setWhy(e.target.value)} placeholder={placeholder} maxLength={140}
        className="min-h-12 rounded-xl border border-slate-300 bg-white px-3" />
      <div className="grid grid-cols-2 gap-2">
        <Button kind="secondary" onClick={onBack}>Back</Button>
        <Button kind={danger ? 'danger' : 'primary'} disabled={!why.trim()} onClick={() => onGo(why.trim())}>{button}</Button>
      </div>
    </div>);
}

/** Back from polish (owner 21-12-2026): the polish person already entered each height after polish; the lab receiver sees the average,
 *  confirms the total weight and may note a spot-check, then accepts with their PIN (no second round of heights) */
function PolishBack({ h, accept, reject }: { h: Handover; accept: (weight: number, note: string | null) => void; reject: () => void }) {
  const nk = useNumKeys();
  const [w, setW] = useState(h.total_ct != null ? String(h.total_ct) : ''); const [note, setNote] = useState('');
  const avg = returnAvgHeight(h.pieces ?? []);
  return (
    <div className="mt-3 grid gap-2">
      <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700">Average height after polish <b className="tabular-nums text-slate-900">{avg.avg != null ? `${avg.avg.toFixed(3)} mm` : '—'}</b>
        {avg.n ? ` · ${avg.n} pcs measured by polish` : ''}{avg.min != null && avg.max != null && avg.n > 1 ? ` · ${avg.min.toFixed(2)}–${avg.max.toFixed(2)} mm` : ''}</p>
      <label className="text-sm font-medium" htmlFor={`w-${h.id}`}>Total weight now (ct)</label>
      <input id={`w-${h.id}`} {...nk} value={w} onChange={(e) => setW(e.target.value.replace(',', '.'))} placeholder="e.g. 131.10"
        className="min-h-12 rounded-xl border border-slate-300 bg-white px-3 tabular-nums" />
      <label className="text-sm font-medium" htmlFor={`n-${h.id}`}>Spot-check (optional)</label>
      <input id={`n-${h.id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={140} placeholder="e.g. #3 4.41 ok, #12 4.38 ok"
        className="min-h-12 rounded-xl border border-slate-300 bg-white px-3" />
      <Button big disabled={!(Number(w) > 0)} onClick={() => accept(Number(w), note.trim() || null)}>Accept with PIN · {amount(h)}{Number(w) > 0 ? ` · ${Number(w).toFixed(2)} ct` : ''}</Button>
      <Button kind="secondary" onClick={reject}>Reject / Mismatch</Button>
    </div>);
}

/** A laser issue (0150): the laser may say on which machines it goes, in the same save (only the laser, 0159). Optional: a lot can wait on the table first. */
function LaserAccept({ h, accept, reject }: { h: Handover; accept: (machines: string[]) => void; reject: () => void }) {
  const { laser } = useLaser(); const { person } = useSession(); const [ids, setIds] = useState<string[]>([]); const [open, setOpen] = useState(false);
  const codes = (laser?.machines ?? []).filter((m) => ids.includes(m.id)).map((m) => m.code);
  return (
    <div className="mt-3 grid gap-2">
      {person?.role === 'laser' && laser && !!laser.machines?.length && <>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-12 items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-3 text-left">
          <span className="text-sm">Machine <b>{codes.length ? codes.join(' + ') : 'Not loaded yet'}</b></span><span className="text-sm font-semibold text-slate-900">{open ? 'Done' : 'Choose'}</span></button>
        {open && <MachinePick laser={laser} jobId={h.id} {...pickFacts(laser.pending.find((j) => j.id === h.id))} value={ids} onChange={setIds} />}
      </>}
      <Button big onClick={() => accept(ids)}>Accept with PIN · {amount(h)}</Button>
      <Button kind="secondary" onClick={reject}>Reject / Mismatch</Button>
    </div>);
}

/** The incoming card list. `focus` (from /scan) puts that handover first and opens it; `compact` hides it when nothing waits. */
/** `kinds`: only these hand-overs (DEPT_KINDS.laser on /laser, .polish on /polish); left out = all (Today, /receive) */
export default function Incoming({ focus: linked, compact, showOthers, kinds, noScan }: { /** the page has its own scan field on top */ noScan?: boolean; focus?: string | null; compact?: boolean; showOthers?: boolean; kinds?: readonly HandoverKind[] }) {
  const { person, boot } = useSession();
  const all = useHandovers(); const { handovers, reload } = all;
  const mine = ofKinds(all.mine, kinds), back = ofKinds(all.back, kinds), sent = ofKinds(all.sent, kinds), others = ofKinds(all.others, kinds);
  const { gate, pinEl } = usePinGate();
  // 02-01-2027: on /polish the polish operator sees a lot the laser sent while it still waits for its approval, with Receive off. Once it is
  // approved it becomes their own "Ready to receive" card: asked every 10 s while one waits, so it turns without a reload
  const gated = person?.role === 'polish' && kinds?.includes('polish') ? others.filter((x) => x.gate === 'polish' && x.status !== 'rejected') : [];
  const pid = person?.personId; const waitingGate = gated.length > 0;
  useEffect(() => (pid && waitingGate ? poll(() => { void refreshHandovers(pid, true); }, 10_000) : undefined), [pid, waitingGate]);
  const shown = [...mine, ...back, ...sent, ...others]; const texts = useLotTexts(shown.map(handLot)); const name = (h: Handover) => texts[shown.findIndex((x) => x.id === h.id)] ?? 'the pieces';
  const [mode, setMode] = useState<{ id: string; m: 'reject' | 'override' | 'fix'; /** an admin corrects it for polish */ why?: string } | null>(null);
  // scan a lot to find its card (owner 23-12-2026): the card is opened, marked and brought into view. A scan never accepts: the PIN does
  // the lots taken back a moment ago on this phone: what comes next (0173)
  const [after, setAfter] = useState<Handover[]>([]); const took = (h: Handover) => { if (h.kind === 'laser_return' || h.kind === 'polish_return') setAfter((l) => [h, ...l.filter((x) => x.id !== h.id)].slice(0, 3)); };
  const router = useRouter(); const [scanned, setScanned] = useState<string | null>(null); const focus = scanned ?? linked; const [asking, setAsking] = useState(false);
  usePeNames([...all.mine, ...all.back, ...all.sent, ...all.others].flatMap((h) => (h.pieces ?? []).map((p) => p.no)));
  useEffect(() => { if (!focus) return; const t = setTimeout(() => document.getElementById(`hand-${focus}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 80); return () => clearTimeout(t); }, [focus, handovers]);
  if (!person) return null;
  const onScan = async (raw: string): Promise<ScanReply> => {
    const s = readScan(raw), every = [...all.mine, ...all.back, ...all.sent, ...all.others]; let f = findHandovers(s, every, infoOf);
    // a code no waiting piece is known by here: ask the server which hand-over it is in (a barcode, a number of the chocolate the pieces came from)
    if (!f.ids.length && !f.note && navigator.onLine) { const { data } = await supabase().rpc('scan_lookup', { p_code: normalizeScan(raw) }); const hit = data as ScanHit | null;
      const by = hit?.handover_id ? every.filter((h) => h.id === hit.handover_id) : hit?.no ? every.filter((h) => h.pieces?.some((p) => p.no === hit.no)) : []; f = { ids: by.map((h) => h.id), sure: by.length === 1 }; }
    const go = (h: Handover): ScanReply => { const here = [...mine, ...back, ...sent, ...gated, ...(showOthers || plainAdmin ? others.filter((x) => x.status !== 'rejected') : [])].some((x) => x.id === h.id);
      if (here) { setScanned(h.id); setAsking(false); } else router.push(`/receive?h=${h.id}`);
      return { ok: true, done: true, text: `Found: ${amount(h)} · ${routeText(handRoute(h))}` }; };
    const hits = f.ids.map((id) => every.find((h) => h.id === id)!);
    if (f.sure) return go(hits[0]);
    if (hits.length) return { ok: false, text: f.note ?? `${s.said} fits ${hits.length} ${hits.length === 1 ? 'lot' : 'lots'} waiting. Which one?`, choose: hits.map((h) => { const l = lotOf(handLot(h).pieces, infoOf);
      return { key: h.id, no: l?.no ?? h.ref_no ?? '', hint: l?.hint, facts: `${amount(h)} · ${routeText(handRoute(h))}`, pick: () => go(h) }; }) };
    return { ok: false, text: f.note ?? `${s.said} is not in a lot that waits for a signature.` };
  };
  const plainAdmin = person.role === 'admin' && !isOwner(person, boot); const looks = isOwner(person, boot);   // the owner only looks (0210)
  const run = (kind: string, title: string, payload: Record<string, unknown>, h?: Handover) => gate(title, async () => {
    await act(kind, payload, person.id); setMode(null); if (h) took(h); void reload();
  });
  const order = (l: Handover[]) => (focus ? [...l].sort((a, b) => Number(b.id === focus) - Number(a.id === focus)) : l);
  if (compact && !after.length && !mine.length && !back.length && !sent.length && !gated.length && !(showOthers && others.some((h) => h.status !== 'rejected'))) return null;
  return (
    <section aria-label="Incoming — confirm receipt" className="grid gap-3">
      <div className="flex items-center justify-between gap-2"><h2 className="text-[15px] font-semibold text-slate-700">Incoming — confirm receipt{mine.length ? ` (${mine.length})` : ''}</h2>
        {!noScan && <button type="button" aria-expanded={asking} onClick={() => setAsking(!asking)} className="press min-h-11 shrink-0 rounded-xl btn-liquid px-4 text-sm font-semibold">{asking ? 'Close scan' : 'Scan a lot'}</button>}</div>
      {after.map((h) => <AfterLab key={h.id} h={h} close={() => setAfter((l) => l.filter((x) => x.id !== h.id))} />)}
      {asking && <ScanField onCode={onScan} title="Scan the lot you received" placeholder="Scan or type the label of the lot" openCamera autoFocus more={(raw) => <Link className="ml-1 underline" href={`/scan?c=${encodeURIComponent(raw)}`}>Open it in Scan</Link>} />}
      {!handovers && !compact ? <p className="text-sm text-slate-500">Loading…</p> : !mine.length && !compact ? <p className="text-sm text-slate-500">Nothing waiting for you.</p> : null}
      {order(mine).map((h) => (
        <HandoverItem key={h.id} h={h} found={h.id === focus} open={!compact || h.id === focus || mine.length === 1}>
          {looks ? null : mode?.id === h.id && mode.m === 'reject' ? (
            <ReasonBox id={`why-${h.id}`} label="What does not match?" placeholder="e.g. 2 pieces missing, carats differ" button="Reject / Mismatch" danger
              onBack={() => setMode(null)} onGo={(why) => run('handover.reject', `Reject ${name(h)}`, { id: h.id, ref_no: h.ref_no, reason: why })} />
          ) : (
            h.kind === 'polish_return' && !h.polish_send ? <PolishBack h={h} accept={(w, note) => run('handover.confirm', `Accept ${amount(h)} · ${w} ct`, { id: h.id, ref_no: h.ref_no, weight: w, note }, h)}
              reject={() => setMode({ id: h.id, m: 'reject' })} />
            : h.gate === 'polish' ? <Approve h={h} go={(x, title) => run('handover.confirm', title, { id: h.id, ref_no: h.ref_no, ...x })} reject={() => setMode({ id: h.id, m: 'reject' })} />
            : h.kind === 'laser' ? <LaserAccept h={h} accept={(m) => run('handover.confirm', `Accept ${amount(h)}`, { id: h.id, ref_no: h.ref_no, ...(m.length ? { machine_ids: m } : {}) })}
              reject={() => setMode({ id: h.id, m: 'reject' })} />
            : <div className="mt-3 grid gap-2">
              {(h.send || h.polish_send) && <Passes type={h.polish_send ? 'polish_job' : 'laser_job'} id={(h.polish_send ?? h.send)!.job_id} but={(h.polish_send ?? h.send)!.job_id} folded title="Earlier passes of this lot" />}
              <Button big onClick={() => run('handover.confirm', `Accept ${amount(h)}`, { id: h.id, ref_no: h.ref_no }, h)}>Accept with PIN · {amount(h)}</Button>
              <Button kind="secondary" onClick={() => setMode({ id: h.id, m: 'reject' })}>Reject / Mismatch</Button>
            </div>)}
        </HandoverItem>))}
      {gated.map((h) => (
        <HandoverItem key={h.id} h={h} found={h.id === focus} open={false} waits={`Pending approval from ${h.to ? `${h.to} / ` : ''}Shift In-Charge`}>
          <div className="mt-3"><Button big disabled>Receive</Button></div>
        </HandoverItem>))}
      {/* turned back by the Lab Office (0159): polish corrects it and sends it again */}
      {back.length > 0 && <h2 className="text-[15px] font-semibold text-slate-700">Turned back to polish ({back.length})</h2>}
      {order(back).map((h) => (
        <HandoverItem key={h.id} h={h} found={h.id === focus} open={false}>
          {!looks && <div className="mt-3 grid gap-2">
            {mode?.id === h.id && mode.m === 'fix' ? <>
              {mode.why && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><b>Corrected by the admin for polish.</b> Reason: {mode.why}</p>}
              <PolishResend h={h} gate={gate} reason={mode.why} done={() => { setMode(null); void reload(); }} /><Button kind="secondary" onClick={() => setMode(null)}>Close</Button></>
              : person.role === 'polish' ? <Button big onClick={() => setMode({ id: h.id, m: 'fix' })}>Correct & send again</Button>
                : <><p className="text-sm text-slate-600">Back at polish: polish corrects it and sends it again.</p>
                  <AdminEntry who="polish" link="Polish cannot correct it? Admin entry" onReason={(why) => setMode({ id: h.id, m: 'fix', why })} /></>}
          </div>}
        </HandoverItem>))}
      {sent.length > 0 && <h2 className="text-[15px] font-semibold text-slate-700">Sent by me ({sent.length})</h2>}
      {order(sent).map((h) => (
        <HandoverItem key={h.id} h={h} found={h.id === focus} open={false}>
          {!looks && <div className="mt-3 grid gap-2">
            {h.status === 'rejected' && h.send ? (person.role !== 'laser' && !h.send.outside
              // sent by an admin for the laser: the correction is the laser's too
              ? <p className="text-sm text-slate-600">Back at the laser: the laser corrects it and sends it again.</p>
              : mode?.id === h.id && mode.m === 'fix' ? <><Resend h={h} gate={gate} done={() => { setMode(null); void reload(); }} /><Button kind="secondary" onClick={() => setMode(null)}>Close</Button></>
                : <Button big onClick={() => setMode({ id: h.id, m: 'fix' })}>Correct & send again</Button>)
            : h.status === 'rejected'
              ? <Button kind="secondary" onClick={() => run('handover.resend', `Send ${name(h)} again`, { id: h.id })}>Send again</Button>
              : recallable(h) ? <Button kind="secondary" onClick={() => run('handover.recall', `Recall ${name(h)}`, { id: h.id, ref_no: h.ref_no })}>Recall / Cancel</Button> : null}
          </div>}
        </HandoverItem>))}
      {(showOthers || plainAdmin) && others.filter((h) => h.status !== 'rejected' && !gated.includes(h)).length > 0 && (
        <>
          <h2 className="text-[15px] font-semibold text-slate-700">Waiting for others</h2>
          <p className="text-sm text-slate-500">The next step for these is blocked until the receiver accepts on their own phone.</p>
          {order(others.filter((h) => h.status !== 'rejected' && !gated.includes(h))).map((h) => (
            <HandoverItem key={h.id} h={h} found={h.id === focus} open={false}>
              {plainAdmin && !h.gate && (mode?.id === h.id && mode.m === 'override' ? (
                <ReasonBox id={`ovr-${h.id}`} label={`Why can ${h.to ?? 'the receiver'} not accept?`} placeholder="e.g. on leave today, phone broken" button="Accept as admin"
                  onBack={() => setMode(null)} onGo={(why) => run('handover.override', `Admin accept for ${h.to ?? 'receiver'}`, { id: h.id, ref_no: h.ref_no, reason: why })} />
              ) : <div className="mt-3"><Button kind="secondary" full onClick={() => setMode({ id: h.id, m: 'override' })}>Receiver missing · Admin override</Button></div>)}
            </HandoverItem>))}
        </>)}
      {pinEl}
    </section>);
}
