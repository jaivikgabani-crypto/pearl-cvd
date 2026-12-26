'use client';
// "To put in box" (owner 25-12-2026): the list on Boxes and Today, and the same confirm under a label after Print. Rules: lib/boxWaiting.ts, 0177.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PeCode } from '@/components/PeCode';
import SignOff, { usePinGate } from '@/components/SignOff';
import { Button, Pill, Section } from '@/components/ui';
import { boxesFor, boxFor, type Confirmed, firstStep, labelHref, lotHint, useBoxWaiting, type WaitBox, type WaitLot } from '@/lib/boxWaiting';
import { isOwner } from '@/lib/desk';
import { act } from '@/lib/floor';
import { uuid } from '@/lib/outbox';
import { peShown } from '@/lib/peNames';
import { announce } from '@/lib/saved';
import { useSession } from '@/lib/session';
import { isPlainAdmin } from '@/lib/sop';

const FEW = 4;
const boxNo = (b: { box_no: string }) => b.box_no;   // a storage box (BOX-1) has no Pearl Exim code
const lotsWord = (n: number) => `${n} lot${n === 1 ? '' : 's'}`;

/** one Admin PIN for all of them; on a phone where someone else is signed in, the Admin picks their name. `may`: an Admin can sign here */
function useConfirm(done: () => void) {
  const { person, boot } = useSession(); const [ask, setAsk] = useState<{ lot: WaitLot; box: WaitBox }[] | null>(null); const [res, setRes] = useState<Confirmed | null>(null);
  const self = isPlainAdmin(person, boot); const may = !!person && !isOwner(person, boot) && (self || !!boot?.people.some((p) => p.role === 'admin' && !p.owner && p.has_pin));
  const el = ask && person ? <SignOff title={`${lotsWord(ask.length)} in ${[...new Set(ask.map((x) => x.box.box_no))].join(', ')} (Admin)`} allowOther={!self} allowedRoles={['admin']} onCancel={() => setAsk(null)}
    onSigned={async (who) => { let r: Confirmed | null = null;
      await act('box.confirm', { lots: ask.map(({ lot, box }) => ({ key: lot.key, box_id: box.id, ...(lot.cells ? { cells: lot.cells } : {}) })), signed_by: who.id }, person.id, undefined, null, { onResult: (x) => { r = x as Confirmed; } });
      // said from the server's answer: a lot that was issued meanwhile was left out
      const a = r as Confirmed | null; setRes(a); setAsk(null); done();
      announce({ level: 'big', title: a?.confirmed ? `${lotsWord(a.confirmed)} in the box` : 'Already confirmed', sub: [...new Set((a?.lots ?? []).map((x) => x.box_no))].join(' · '), state: 'confirmed' }); }} /> : null;
  const made = (res?.lots ?? []).filter((x) => x.key.startsWith('pieces:') && x.packet_id);
  const note = res && (made.length > 0 || res.skipped.length > 0) ? <div role="status" className="space-y-1 rounded-2xl bg-slate-500/10 p-3 text-sm text-slate-800">
    {made.map((x) => <p key={x.key}>Packet <PeCode no={x.packet_no} /> made in {boxNo(x)}. <Link className="font-semibold text-sky-700 underline" href={`/boxes?box=${x.packet_id}&print=label`}>Print its label</Link></p>)}
    {res.skipped.map((x) => <p key={x.no} className="text-amber-900">Left out: <PeCode no={x.no} /> ({x.why})</p>)}</div> : null;
  return { may, ask: (xs: { lot: WaitLot; box: WaitBox }[]) => { setRes(null); setAsk(xs); }, el, note };
}

/** held pieces lie loose: their packet first (REJECT · PE12-AUG01 (6 pcs)), then its label */
function useMakePacket() {
  const { person, boot, can } = useSession(); const { gate, pinEl } = usePinGate(); const router = useRouter();
  const make = (l: WaitLot) => person && gate('New packet', async () => { const id = uuid(); const name = [l.hold, l.ident ?? peShown(l.batch_no, lotHint(l)).code].filter(Boolean).join(' · ');
    await act('box.create', { box_id: id, name: `${name} (${l.pcs} pcs)`, purpose: 'packet', block_ids: l.blocks ?? [], seed_ids: l.seeds ?? [] }, person.id);
    router.push(`/boxes?box=${id}&print=label`); });
  return { make: can('stock.boxes') && !isOwner(person, boot) ? make : null, pinEl };
}

const sub = (l: WaitLot) => [l.kind === 'pieces' ? 'Separate pieces' : l.kind === 'held' ? 'Held pieces' : null, l.pcs ? `${l.pcs} pcs` : null, l.ct ? `${l.about ? '≈ ' : ''}${Number(l.ct).toFixed(2)} ct` : null].filter(Boolean).join(' · ');
const Tag = ({ l }: { l: WaitLot }) => (l.hold ? <Pill tone={l.hold === 'REJECT' ? 'red' : l.hold === 'OK' ? 'green' : 'amber'}>{l.hold === '?' ? 'OK or REJECT?' : l.hold}</Pill> : null);
const link = 'flex min-h-11 items-center px-1 text-sm font-semibold text-sky-700 underline';
function BoxSelect({ l, boxes, value, onChange }: { l: WaitLot; boxes: WaitBox[]; value: string; onChange: (id: string) => void }) {
  return <select className="h-11 rounded-xl border border-slate-300 bg-white px-2 text-sm font-semibold" value={value} onChange={(e) => onChange(e.target.value)} aria-label={`Box for ${peShown(l.no, lotHint(l)).code}`}>
    {!value && <option value="">Box…</option>}{boxesFor(l, boxes).map((b) => <option key={b.id} value={b.id}>{boxNo(b)}</option>)}</select>;
}

/** the list: tick what lies in its box, one PIN for all. Nothing waits = nothing shown */
export default function BoxWaiting() {
  const { data, reload } = useBoxWaiting(); const [sel, setSel] = useState<Set<string>>(new Set()); const [box, setBox] = useState<Record<string, string>>({}); const [all, setAll] = useState(false);
  const c = useConfirm(() => { setSel(new Set()); void reload(); }); const mk = useMakePacket();
  const lots = data?.lots ?? [], boxes = data?.boxes ?? []; if (!lots.length) return c.note;
  const at = (l: WaitLot) => boxFor(l, boxes, box[l.key]); const ready = lots.filter((l) => !firstStep(l) && at(l)); const picked = ready.filter((l) => sel.has(l.key)); const full = ready.length > 0 && picked.length === ready.length;
  const flip = (k: string) => setSel((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n; });
  return <Section title={`To put in box (${lots.length})`}><div className="surface overflow-hidden rounded-2xl" data-box-waiting>
    <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-2"><p className="text-sm text-slate-600">Paste the label, put it in the box, then confirm. The laser can take it any time.</p>
      {c.may && ready.length > 1 && <button type="button" className="min-h-11 shrink-0 px-1 text-sm font-semibold text-sky-700" onClick={() => setSel(full ? new Set() : new Set(ready.map((l) => l.key)))}>{full ? 'Clear' : 'Select all'}</button>}</div>
    <ul className="divide-y divide-slate-200">{(all ? lots : lots.slice(0, FEW)).map((l) => { const step = firstStep(l), href = labelHref(l), b = at(l);
      return <li key={l.key} className="flex flex-wrap items-center gap-x-3 px-4 py-2">
        <label className="flex min-h-11 min-w-0 flex-1 basis-52 items-center gap-3">
          {c.may && !step && <input type="checkbox" className="h-6 w-6 shrink-0" disabled={!b} checked={sel.has(l.key) && !!b} onChange={() => flip(l.key)} aria-label={`In the box: ${peShown(l.no, lotHint(l)).code}`} />}
          <span className="min-w-0"><span className="flex flex-wrap items-center gap-x-2"><PeCode no={l.no} hint={lotHint(l)} /><Tag l={l} /></span><span className="block text-sm text-slate-600">{sub(l)}</span></span></label>
        <span className="ml-auto flex items-center gap-2">
          {href && <Link href={href} className={link}>Label</Link>}
          {step === 'decide' ? <Link href="/hold" className={link}>Mark OK / REJECT</Link>
            : step === 'packet' ? (mk.make ? <button type="button" className={link} onClick={() => mk.make!(l)}>Make packet + label</button> : <span className="text-sm text-slate-600">Packet first</span>)
            : c.may ? <BoxSelect l={l} boxes={boxes} value={b?.id ?? ''} onChange={(id) => setBox((x) => ({ ...x, [l.key]: id }))} /> : <span className="text-sm font-semibold text-slate-700">{l.to_box ?? ''}</span>}</span>
      </li>; })}</ul>
    {lots.length > FEW && <button type="button" className="min-h-11 w-full border-t border-slate-200 text-sm font-semibold text-sky-700" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${lots.length}`}</button>}
    {picked.length > 0 && <div className="border-t border-slate-200 p-3"><Button big full onClick={() => c.ask(picked.map((l) => ({ lot: l, box: at(l)! })))}>Confirm {picked.length} in box · Admin PIN</Button></div>}
  </div>{c.note}{c.el}{mk.pinEl}</Section>;
}

/** under a label, after Print: this one lot. The app cannot know that the printer printed, so the Admin's PIN says it */
export function ConfirmBox({ match }: { match: (l: WaitLot) => boolean }) {
  const { data, reload } = useBoxWaiting(); const [to, setTo] = useState(''); const c = useConfirm(() => void reload());
  const lots = (data?.lots ?? []).filter((l) => match(l) && firstStep(l) !== 'packet'); const boxes = data?.boxes ?? []; const l = lots[0];
  if (!l) return c.note && <div className="no-print">{c.note}</div>;
  const b = boxFor(l, boxes, to);
  return <section className="no-print surface space-y-2 rounded-2xl p-4" aria-label="Put in box" data-box-waiting>
    <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">Put in box</h2><Tag l={l} /><Pill tone="amber">Not in the box yet</Pill></div>
    <p className="text-sm text-slate-600">Print, paste the label, put it in the box, then confirm.</p>
    {firstStep(l) === 'decide' ? <Link href="/hold" className={link}>Mark OK / REJECT first</Link> : c.may ? <div className="flex items-center gap-2">
      <BoxSelect l={l} boxes={boxes} value={b?.id ?? ''} onChange={setTo} />
      <Button full disabled={!b} onClick={() => b && c.ask(lots.map((x) => ({ lot: x, box: b })))}>{b ? `In ${boxNo(b)} · Admin PIN` : 'Choose the box'}</Button></div>
      : <p className="text-sm text-slate-700">An Admin confirms it{l.to_box ? ` in ${l.to_box}` : ''}.</p>}
    {c.note}{c.el}
  </section>;
}
