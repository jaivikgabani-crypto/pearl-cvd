'use client';
// "To put in box" (owner 25-12-2026): the list on Boxes and Today, and the same confirm under a label after Print. Rules: lib/boxWaiting.ts, 0177.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PeCode } from '@/components/PeCode';
import { useAdminPin } from '@/components/AdminPin';
import BoxMark, { BoxPick } from '@/components/boxes/BoxMark';
import { usePinGate } from '@/components/SignOff';
import { Button, Pill, Section } from '@/components/ui';
import { boxTitle } from '@/lib/boxRole';
import { boxesFor, type Confirmed, firstStep, labelHref, lotHint, useBoxWaiting, type WaitBox, type WaitLot } from '@/lib/boxWaiting';
import { isOwner } from '@/lib/desk';
import { act } from '@/lib/floor';
import { madeGroups } from '@/lib/newNumbers';
import { uuid } from '@/lib/outbox';
import { peShown } from '@/lib/peNames';
import { announce } from '@/lib/saved';
import { useSession } from '@/lib/session';

const FEW = 4;
const lotsWord = (n: number) => `${n} lot${n === 1 ? '' : 's'}`;

/** one Admin PIN for all of them; on a phone where someone else is signed in, the Admin picks their name. `may`: an Admin can sign here */
function useConfirm(done: () => void, boxes: WaitBox[]) {
  const { person } = useSession(); const { may, askAdmin, adminEl } = useAdminPin(); const [res, setRes] = useState<Confirmed | null>(null); const nameOf = (no: string) => { const b = boxes.find((x) => x.box_no === no); return b ? boxTitle(b) : no; };
  const ask = (lots: WaitLot[], box: WaitBox) => { setRes(null); if (person) askAdmin(`${lotsWord(lots.length)} in ${boxTitle(box)}`, async (admin) => { let r: Confirmed | null = null;
      await act('box.confirm', { lots: lots.map((lot) => ({ key: lot.key, box_id: box.id, ...(lot.cells ? { cells: lot.cells } : {}) })), signed_by: admin }, person.id, undefined, null, { onResult: (x) => { r = x as Confirmed; } });
      // said from the server's answer: a lot that was issued meanwhile was left out
      const a = r as Confirmed | null; setRes(a); done();
      announce({ level: 'big', title: a?.confirmed ? `${lotsWord(a.confirmed)} in the box` : 'Already confirmed', made: madeGroups(a), sub: [...new Set((a?.lots ?? []).map((x) => nameOf(x.box_no)))].join(' · '), state: 'confirmed' }); }); };
  const made = (res?.lots ?? []).filter((x) => x.key.startsWith('pieces:') && x.packet_id);
  const note = res && (made.length > 0 || res.skipped.length > 0) ? <div role="status" className="space-y-1 rounded-2xl bg-slate-500/10 p-3 text-sm text-slate-800">
    {made.map((x) => <p key={x.key}>Packet <PeCode no={x.packet_no} /> made in {nameOf(x.box_no)}. <Link className="font-semibold text-slate-900 underline" href={`/packet?id=${x.packet_id}&print=label`}>Print its label</Link></p>)}
    {res.skipped.map((x) => <p key={x.no} className="text-amber-900">Left out: <PeCode no={x.no} /> ({x.why})</p>)}</div> : null;
  return { may, ask, el: adminEl, note };
}

/** held pieces lie loose: their packet first (REJECT · PE12-AUG01 (6 pcs)), then its label */
function useMakePacket() {
  const { person, boot, can } = useSession(); const { gate, pinEl } = usePinGate(); const router = useRouter();
  const make = (l: WaitLot) => person && gate('New packet', async () => { const id = uuid(); const name = [l.hold, l.ident ?? peShown(l.batch_no, lotHint(l)).code].filter(Boolean).join(' · ');
    await act('box.create', { box_id: id, name: `${name} (${l.pcs} pcs)`, purpose: 'packet', block_ids: l.blocks ?? [], seed_ids: l.seeds ?? [] }, person.id);
    router.push(`/packet?id=${id}&print=label`); });
  return { make: can('stock.boxes') && !isOwner(person, boot) ? make : null, pinEl };
}

const sub = (l: WaitLot) => [l.kind === 'pieces' ? 'Separate pieces' : l.kind === 'held' ? 'Held pieces' : null, l.pcs ? `${l.pcs} pcs` : null, l.ct ? `${l.about ? '≈ ' : ''}${Number(l.ct).toFixed(2)} ct` : null].filter(Boolean).join(' · ');
const Tag = ({ l }: { l: WaitLot }) => (l.hold ? <Pill tone={l.hold === 'REJECT' ? 'red' : l.hold === 'OK' ? 'green' : 'amber'}>{l.hold === '?' ? 'OK or REJECT?' : l.hold}</Pill> : null);
const link = 'flex min-h-11 items-center px-1 text-sm font-semibold text-slate-900 underline';

/** the list: tick what is ready, choose its box, one PIN for all. The box is always chosen by hand (owner 27-12-2026): the usual one is only marked. Nothing waits = nothing shown */
export default function BoxWaiting() {
  const { can } = useSession(); const { data, reload } = useBoxWaiting(); const [sel, setSel] = useState<Set<string>>(new Set()); const [to, setTo] = useState(''); const [all, setAll] = useState(false);
  const lots = data?.lots ?? [], boxes = data?.boxes ?? []; const c = useConfirm(() => { setSel(new Set()); setTo(''); void reload(); }, boxes); const mk = useMakePacket(); if (!lots.length) return c.note;
  const ready = lots.filter((l) => !firstStep(l)); const picked = ready.filter((l) => sel.has(l.key)); const full = ready.length > 0 && picked.length === ready.length;
  const fits = boxes.filter((b) => picked.every((l) => boxesFor(l, [b]).length)); const box = fits.find((b) => b.id === to); const usual = new Set(picked.map((l) => l.to_box));
  const pick = (n: Set<string>) => { setSel(n); setTo(''); };
  const flip = (k: string) => { const n = new Set(sel); if (!n.delete(k)) n.add(k); pick(n); };
  return <Section title={`After cycle · To put in box (${lots.length})`}><div className="surface overflow-hidden rounded-2xl" data-box-waiting>
    <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-2"><p className="text-sm text-slate-600">Paste the label, tick the lots, then choose their box. The laser can take them any time.</p>
      {c.may && ready.length > 1 && <button type="button" className="min-h-11 shrink-0 px-1 text-sm font-semibold text-slate-900 underline" onClick={() => pick(full ? new Set() : new Set(ready.map((l) => l.key)))}>{full ? 'Clear' : 'Select all'}</button>}</div>
    <ul className="divide-y divide-slate-200">{(all ? lots : lots.slice(0, FEW)).map((l) => { const step = firstStep(l), href = labelHref(l), b = boxes.find((x) => x.box_no === l.to_box);
      return <li key={l.key} className="flex flex-wrap items-center gap-x-3 px-4 py-2">
        <label className="flex min-h-11 min-w-0 flex-1 basis-52 items-center gap-3">
          {c.may && !step && <input type="checkbox" className="h-6 w-6 shrink-0" checked={sel.has(l.key)} onChange={() => flip(l.key)} aria-label={`Put in a box: ${peShown(l.no, lotHint(l)).code}`} />}
          <span className="min-w-0"><span className="flex flex-wrap items-center gap-x-2"><PeCode no={l.no} hint={lotHint(l)} /><Tag l={l} />{!!l.plan?.length && <Pill tone="blue">Laser plan: {l.plan.join(', ')}</Pill>}</span><span className="block text-sm text-slate-600">{sub(l)}{!step && b && <> · usually {boxTitle(b)}</>}</span></span></label>
        <span className="ml-auto flex flex-wrap items-center justify-end gap-x-3">
          {l.kind === 'chocolate' && l.cycle_id && can('floor.end_cycle') && <Link href={`/heat?cycle=${l.cycle_id}`} className={link}>Heat treatment</Link>}
          {(l.kind === 'chocolate' || l.kind === 'pieces') && l.batch_no && can('laser.issue') && <Link href={`/laser?batch=${encodeURIComponent(l.batch_no)}`} className={link}>Direct to laser</Link>}
          {href && <Link href={href} className={link}>Print label</Link>}
          {step === 'decide' ? <Link href="/hold" className={link}>Mark OK / REJECT</Link>
            : step === 'packet' ? (mk.make ? <button type="button" className={link} onClick={() => mk.make!(l)}>Make packet + label</button> : <span className="text-sm text-slate-600">Packet first</span>) : null}</span>
      </li>; })}</ul>
    {lots.length > FEW && <button type="button" className="min-h-11 w-full border-t border-slate-200 text-sm font-semibold text-slate-900" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${lots.length}`}</button>}
    {picked.length > 0 && <div className="space-y-3 border-t border-slate-200 p-3"><h3 className="text-sm font-semibold text-slate-700">Which box for {lotsWord(picked.length)}?</h3>
      {!fits.length && <p role="alert" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">No one box may hold all of these. Tick lots that go in the same box.</p>}
      <BoxPick boxes={fits} value={to} usual={usual.size === 1 ? [...usual][0] : null} onChange={setTo} />
      <Button big full disabled={!box} onClick={() => box && c.ask(picked, box)}>{box ? `${lotsWord(picked.length)} in ${boxTitle(box)} · Admin PIN` : 'Choose the box'}</Button></div>}
  </div>{c.note}{c.el}{mk.pinEl}</Section>;
}

/** under a label, after Print: this one lot. The app cannot know that the printer printed, so the Admin's PIN says it */
export function ConfirmBox({ match }: { match: (l: WaitLot) => boolean }) {
  const { data, reload } = useBoxWaiting(); const [to, setTo] = useState(''); const boxes = data?.boxes ?? []; const c = useConfirm(() => void reload(), boxes);
  const lots = (data?.lots ?? []).filter((l) => match(l) && firstStep(l) !== 'packet'); const l = lots[0];
  if (!l) return c.note && <div className="no-print">{c.note}</div>;
  const fits = boxesFor(l, boxes), b = fits.find((x) => x.id === to), usual = boxes.find((x) => x.box_no === l.to_box);
  return <section className="no-print surface space-y-3 rounded-2xl p-4" aria-label="Put in box" data-box-waiting>
    <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">Put in box</h2><Tag l={l} /><Pill tone="amber">Not in the box yet</Pill></div>
    {firstStep(l) === 'decide' ? <Link href="/hold" className={link}>Mark OK / REJECT first</Link> : c.may ? <>
      <p className="text-sm text-slate-600">Print, paste the label, then choose the box it goes in.</p>
      <BoxPick boxes={fits} value={to} usual={l.to_box} onChange={setTo} />
      <Button full disabled={!b} onClick={() => b && c.ask(lots, b)}>{b ? `In ${boxTitle(b)} · Admin PIN` : 'Choose the box'}</Button></>
      : <p className="flex flex-wrap items-center gap-2 text-sm text-slate-700">An Admin puts it in its box{usual && <>: usually <BoxMark b={usual} /></>}</p>}
    {c.note}{c.el}
  </section>;
}
