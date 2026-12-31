'use client';
// "To put in box" (owner 25-12-2026): the list on Boxes and Today, and the same confirm under a label after Print. Rules: lib/boxWaiting.ts, 0177.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PeCode } from '@/components/PeCode';
import { useAdminPin } from '@/components/AdminPin';
import BoxMark, { BoxPick } from '@/components/boxes/BoxMark';
import { usePinGate } from '@/components/SignOff';
import GradeLot, { type GradePiece } from '@/components/GradeLot';
import { Button, Pill, Section } from '@/components/ui';
import Sheet from '@/components/ui/Sheet';
import { boxTitle, ROLE_COLOR } from '@/lib/boxRole';
import { boxesFor, type Confirmed, firstStep, labelHref, lotHint, useBoxWaiting, type WaitBox, type WaitLot, waitTime } from '@/lib/boxWaiting';
import { type Box, inPkt } from '@/lib/boxView';
import { isOwner } from '@/lib/desk';
import { act } from '@/lib/floor';
import { madeGroups } from '@/lib/newNumbers';
import { lotStanding } from '@/lib/lotStanding';
import { uuid } from '@/lib/outbox';
import { useBoxBoard } from '@/lib/packets';
import { placeLots } from '@/lib/placeBox';
import { peShown } from '@/lib/peNames';
import { announce } from '@/lib/saved';
import { useSession } from '@/lib/session';

const FEW = 3;
const lotsWord = (n: number) => `${n} lot${n === 1 ? '' : 's'}`;

/** one Admin PIN for all of them; on a phone where someone else is signed in, the Admin picks their name. `may`: an Admin can sign here */
export function useConfirm(done: () => void, boxes: WaitBox[]) {
  const { person } = useSession(); const { may, askAdmin, adminEl } = useAdminPin(); const [res, setRes] = useState<Confirmed | null>(null); const nameOf = (no: string) => { const b = boxes.find((x) => x.box_no === no); return b ? boxTitle(b) : no; };
  /** `into`: one box for all of them, or each lot its own (box.confirm takes a box per lot) */
  const ask = (lots: WaitLot[], into: WaitBox | ((l: WaitLot) => WaitBox)) => { setRes(null); const of = typeof into === 'function' ? into : () => into;
    const names = [...new Set(lots.map((l) => boxTitle(of(l))))]; if (person) askAdmin(`${lotsWord(lots.length)} in ${names.join(' + ')}`, async (admin) => { let r: Confirmed | null = null;
      await act('box.confirm', { lots: lots.map((lot) => ({ key: lot.key, box_id: of(lot).id, ...(lot.cells ? { cells: lot.cells } : {}) })), signed_by: admin }, person.id, undefined, null, { onResult: (x) => { r = x as Confirmed; } });
      // said from the server's answer: a lot that was issued meanwhile was left out
      const a = r as Confirmed | null; setRes(a); done();
      announce({ level: 'big', title: a?.confirmed ? `${lotsWord(a.confirmed)} in the box` : 'Already confirmed', made: madeGroups(a), sub: [...new Set((a?.lots ?? []).map((x) => nameOf(x.box_no)))].join(' · '), state: 'confirmed' }); }); };
  const made = (res?.lots ?? []).filter((x) => x.key.startsWith('pieces:') && x.packet_id);
  const note = res && (made.length > 0 || res.skipped.length > 0) ? <div role="status" className="space-y-1 rounded-2xl bg-slate-500/10 p-3 text-sm text-slate-800">
    {made.map((x) => <p key={x.key}>Packet <PeCode no={x.packet_no} /> made in {nameOf(x.box_no)}. <Link className={chip} href={`/packet?id=${x.packet_id}&print=label`}>Print its label</Link></p>)}
    {res.skipped.map((x) => <p key={x.no} className="text-amber-900">Left out: <PeCode no={x.no} /> ({x.why})</p>)}</div> : null;
  /** no box at all (owner 31-12-2026): a packet or chocolate stays in the Lab, ready to issue (box.place, box null) */
  const keep = (lots: WaitLot[]) => { setRes(null); if (person) askAdmin(`${lotsWord(lots.length)}: keep in the Lab, no box`, async (admin) => {
    await placeLots(lots.map((l) => ({ type: l.kind as 'packet' | 'chocolate', id: l.id })), null, admin, person.id, 'Kept in the Lab without a box'); done(); }); };
  return { may, ask, keep, el: adminEl, note };
}

/** only a lot with its own number can be kept out: loose pieces get their packet first */
export const keepable = (lots: WaitLot[]) => lots.length > 0 && lots.every((l) => l.kind === 'packet' || l.kind === 'chocolate');
export const KeepOut = ({ lots, keep }: { lots: WaitLot[]; keep: (l: WaitLot[]) => void }) => (keepable(lots) ? <Button kind="secondary" full onClick={() => keep(lots)}>Keep in Lab · no box · Admin PIN</Button> : null);
/** the pieces of a lot that may still be marked OK / REJECT */
export const gradeable = (l: WaitLot) => l.kind === 'packet' && !l.hold;

/** held pieces lie loose: their packet first (REJECT · PE12-AUG01 (6 pcs)), then its label */
export function useMakePacket() {
  const { person, boot, can } = useSession(); const { gate, pinEl } = usePinGate(); const router = useRouter();
  const make = (l: WaitLot) => person && gate('New packet', async () => { const id = uuid(); const name = [l.hold, l.ident ?? peShown(l.batch_no, lotHint(l)).code].filter(Boolean).join(' · ');
    await act('box.create', { box_id: id, name: `${name} (${l.pcs} pcs)`, purpose: 'packet', block_ids: l.blocks ?? [], seed_ids: l.seeds ?? [] }, person.id);
    router.push(`/packet?id=${id}&print=label`); });
  return { make: can('stock.boxes') && !isOwner(person, boot) ? make : null, pinEl };
}

const sub = (l: WaitLot) => [l.kind === 'pieces' ? 'Separate pieces' : l.kind === 'held' ? 'Held pieces' : null, l.pcs ? `${l.pcs} pcs` : null, l.ct ? `${l.about ? '≈ ' : ''}${Number(l.ct).toFixed(2)} ct` : null].filter(Boolean).join(' · ');
const Tag = ({ l }: { l: WaitLot }) => (l.hold ? <Pill tone={l.hold === 'REJECT' ? 'red' : l.hold === 'OK' ? 'green' : 'amber'}>{l.hold === '?' ? 'OK or REJECT?' : l.hold}</Pill> : null);
/** a quiet 44px button: no underlined text links on these cards */
const chip = 'press btn-glass inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl px-3 text-sm font-semibold text-slate-900';
/** the box a lot is meant for, in its role's colour (0180 roles, PR 168 colours) */
export function ToBox({ b }: { b: WaitBox }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${b.role ? ROLE_COLOR[b.role].tint : 'bg-slate-500/10 text-slate-700'}`} data-to-box={b.role ?? 'any'}>{boxTitle(b)}</span>;
}

/** what else can be done with a lot, behind "⋯" */
export const lotActions = (l: WaitLot, can: (p: string) => boolean) => [
  ...(l.kind === 'chocolate' && l.cycle_id && can('floor.end_cycle') ? [{ label: 'Heat treatment', href: `/heat?cycle=${l.cycle_id}` }] : []),
  ...((l.kind === 'chocolate' || l.kind === 'pieces') && l.batch_no && can('laser.issue') ? [{ label: 'Direct to laser', href: `/laser?batch=${encodeURIComponent(l.batch_no)}` }] : [])];

/** the list: tick what is ready, choose its box, one PIN for all. The box is always chosen by hand (owner 27-12-2026): the usual one is only marked.
 *  Nothing waits = nothing shown. `compact` (Today): the first three, the rest behind "Show all" */
export default function BoxWaiting({ compact }: { compact?: boolean }) {
  const { can } = useSession(); const { data, reload } = useBoxWaiting(); const [sel, setSel] = useState<Set<string>>(new Set()); const [to, setTo] = useState(''); const [all, setAll] = useState(false); const [more, setMore] = useState<string | null>(null);
  const board = useBoxBoard(); const [grade, setGrade] = useState<GradePiece[] | null>(null);
  const piecesOf = (l: WaitLot) => { const p = board?.find((b) => b.id === l.packet_id); return p ? inPkt(p as unknown as Box).map((i) => ({ id: i.id, no: i.no })) : []; };
  const lots = data?.lots ?? [], boxes = data?.boxes ?? []; const c = useConfirm(() => { setSel(new Set()); setTo(''); void reload(); }, boxes); const mk = useMakePacket(); if (!lots.length) return c.note;
  const ready = lots.filter((l) => !firstStep(l)); const picked = ready.filter((l) => sel.has(l.key)); const full = ready.length > 0 && picked.length === ready.length;
  const stand = (l: WaitLot) => lotStanding(l, boxes);
  const fits = boxes.filter((b) => picked.every((l) => boxesFor(l, [b]).length)); const box = fits.find((b) => b.id === to); const usual = new Set(picked.map((l) => stand(l).box?.box_no ?? null));
  const pick = (n: Set<string>) => { setSel(n); setTo(''); };
  const flip = (k: string) => { const n = new Set(sel); if (!n.delete(k)) n.add(k); pick(n); };
  const actions = (l: WaitLot) => lotActions(l, can);
  const open = lots.find((l) => l.key === more);
  return <Section><div className="surface overflow-hidden rounded-2xl" data-box-waiting>
    <div className="flex min-h-14 items-center justify-between gap-2 border-b border-slate-200 px-3 py-1.5"><h2 className="flex items-center gap-2 font-semibold">To put in box <Pill>{lots.length}</Pill></h2>
      {c.may && ready.length > 1 && <button type="button" className={chip} onClick={() => pick(full ? new Set() : new Set(ready.map((l) => l.key)))}>{full ? 'Clear' : 'Select all'}</button>}</div>
    <ul className="divide-y divide-slate-200">{(compact && !all ? lots.slice(0, FEW) : lots).map((l) => { const step = firstStep(l), href = labelHref(l), { box: b, wrong } = stand(l), name = peShown(l.no, lotHint(l)).code, when = waitTime(l);
      return <li key={l.key} className="px-3 py-2" data-lot={l.kind}>
        <div className="flex items-center gap-2">
          <label className="flex min-h-11 min-w-0 flex-1 items-center gap-3">
            {c.may && !step && <input type="checkbox" className="h-6 w-6 shrink-0" checked={sel.has(l.key)} onChange={() => flip(l.key)} aria-label={`Put in a box: ${name}`} />}
            <span className="flex min-w-0 flex-wrap items-center gap-x-2"><b><PeCode no={l.no} hint={lotHint(l)} /></b><Tag l={l} /></span></label>
          {href && <Link href={href} className={chip} aria-label={`Print label: ${name}`}>Label</Link>}
          {(actions(l).length > 0 || gradeable(l)) && <button type="button" className={`${chip} w-11 !px-0`} aria-haspopup="dialog" aria-label={`More for ${name}`} onClick={() => setMore(l.key)}>⋯</button>}
        </div>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600"><span className="tabular-nums">{sub(l)}{when && <> · <span className="whitespace-nowrap">{when}</span></>}</span>{!step && b && <ToBox b={b} />}{step !== 'decide' && wrong && <span data-now-in>now in {boxTitle(wrong)}</span>}</p>
        {!!l.plan?.length && <p className="mt-1 truncate rounded-lg bg-slate-500/10 px-2 py-1 text-xs font-medium text-slate-800" aria-label="Laser plan">{l.plan.join(' · ')}</p>}
        {step === 'decide' ? <p className="mt-1"><Link href="/hold" className={chip}>Mark OK / REJECT</Link></p>
          : step === 'packet' ? <p className="mt-1">{mk.make ? <button type="button" className={chip} onClick={() => mk.make!(l)}>Make packet + label</button> : <span className="text-sm text-slate-600">Packet first</span>}</p> : null}
      </li>; })}</ul>
    {compact && lots.length > FEW && <button type="button" className="min-h-12 w-full border-t border-slate-200 text-sm font-semibold text-slate-900" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${lots.length}`}</button>}
    {picked.length > 0 && <div className="space-y-3 border-t border-slate-200 p-3"><h3 className="text-sm font-semibold text-slate-700">Which box for {lotsWord(picked.length)}?</h3>
      {!fits.length && <p role="alert" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">No one box may hold all of these. Tick lots that go in the same box.</p>}
      <BoxPick boxes={fits} value={to} usual={usual.size === 1 ? [...usual][0] : null} onChange={setTo} />
      <Button big full disabled={!box} onClick={() => box && c.ask(picked, box)}>{box ? `${lotsWord(picked.length)} in ${boxTitle(box)} · Admin PIN` : 'Choose the box'}</Button>
      {c.may && <KeepOut lots={picked} keep={c.keep} />}</div>}
  </div>
    {open && <Sheet label={`More for ${peShown(open.no, lotHint(open)).code}`} title={<PeCode no={open.no} hint={lotHint(open)} />} close={() => setMore(null)}>
      {actions(open).map((a) => <Button key={a.href} kind="secondary" full href={a.href} onClick={() => setMore(null)}>{a.label}</Button>)}
      {gradeable(open) && can('floor.start_cycle') && <Button kind="secondary" full onClick={() => { setGrade(piecesOf(open)); setMore(null); }}>Mark OK / REJECT pieces</Button>}</Sheet>}
    {grade && <GradeLot pieces={grade} close={() => setGrade(null)} saved={() => void reload()} />}
    {c.note}{c.el}{mk.pinEl}</Section>;
}

/** under a label, after Print: this one lot. The app cannot know that the printer printed, so the Admin's PIN says it */
export function ConfirmBox({ match }: { match: (l: WaitLot) => boolean }) {
  const { data, reload } = useBoxWaiting(); const [to, setTo] = useState(''); const boxes = data?.boxes ?? []; const c = useConfirm(() => void reload(), boxes);
  const lots = (data?.lots ?? []).filter((l) => match(l) && firstStep(l) !== 'packet'); const l = lots[0];
  if (!l) return c.note && <div className="no-print">{c.note}</div>;
  const fits = boxesFor(l, boxes), b = fits.find((x) => x.id === to), usual = lotStanding(l, boxes).box;
  return <section className="no-print surface space-y-3 rounded-2xl p-4" aria-label="Put in box" data-box-waiting>
    <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">Put in box</h2><Tag l={l} /><Pill tone="amber">Not in the box yet</Pill></div>
    {firstStep(l) === 'decide' ? <Link href="/hold" className={chip}>Mark OK / REJECT first</Link> : c.may ? <>
      <p className="text-sm text-slate-600">Print, paste the label, then choose the box it goes in.</p>
      <BoxPick boxes={fits} value={to} usual={usual?.box_no} onChange={setTo} />
      <Button full disabled={!b} onClick={() => b && c.ask(lots, b)}>{b ? `In ${boxTitle(b)} · Admin PIN` : 'Choose the box'}</Button>
      <KeepOut lots={lots.slice(0, 1)} keep={c.keep} /></>
      : <p className="flex flex-wrap items-center gap-2 text-sm text-slate-700">An Admin puts it in its box{usual && <>: usually <BoxMark b={usual} /></>}</p>}
    {c.note}{c.el}
  </section>;
}
