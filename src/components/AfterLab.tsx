'use client';
// "What next?" (owner 24-12-2026): right after the Lab took a lot back from the laser or polish, the usual next step is one tap away.
import { useState } from 'react';
import Link from 'next/link';
import { useAdminPin } from '@/components/AdminPin';
import GradeLot from '@/components/GradeLot';
import { BoxPick } from '@/components/boxes/BoxMark';
import { PeCode } from '@/components/PeCode';
import { usePinGate } from '@/components/SignOff';
import { boxTitle, mayHold, type PieceState } from '@/lib/boxRole';
import { useBoxWaiting } from '@/lib/boxWaiting';
import { placeLots } from '@/lib/placeBox';
import { Button } from '@/components/ui';
import { handLot, useLotTexts } from '@/components/LotTitle';
import { act, useFloor } from '@/lib/floor';
import type { Handover } from '@/lib/handover';
import { polishStop } from '@/lib/laserRules';
import { uuid } from '@/lib/outbox';
import { nextSteps } from '@/lib/passes';
import { usePolish } from '@/lib/polish';
import { useSession } from '@/lib/session';

/** where it goes now (owner 27-12-2026): the Admin chooses the box by hand and signs, or says that it stays out. Not answered = it waits in "To put in box" */
function WhichBox({ h, whole, state }: { h: Handover; whole: boolean; /** what the pieces are now (0190) */ state: PieceState }) {
  const { person } = useSession(); const boxes = useBoxWaiting().data?.boxes.filter((b) => b.role && mayHold(b, whole ? { chocolate: true } : { states: [state] })) ?? []; const { may, askAdmin, adminEl } = useAdminPin();
  const [to, setTo] = useState(''); const [said, setSaid] = useState<string | null>(null); const [made, setMade] = useState<{ id: string; no: string }[]>([]); const b = boxes.find((x) => x.id === to);
  if (!boxes.length || !may || !person) return null;
  if (said) return <div className="space-y-1 rounded-xl bg-slate-500/10 p-3 text-sm text-slate-800"><p className="font-semibold">{said}</p>{made.map((m) => <p key={m.id}>Its packet <PeCode no={m.no} />: <Link href={`/packet?id=${m.id}&print=label`} className="font-semibold text-slate-900 underline">Print the label</Link></p>)}</div>;
  return <div className="space-y-2" data-which-box><h3 className="text-sm font-semibold text-slate-700">Which box does it go in?</h3>
    <BoxPick boxes={boxes} value={to} none="Keep in Lab · no box (issue or batch now)" onChange={setTo} />
    <Button full kind="secondary" disabled={!to} onClick={() => askAdmin(b ? `Put it in ${boxTitle(b)}` : 'Keep it out of the boxes', async (admin) => {
      const r = await placeLots([{ type: 'handover', id: h.id }], b ? { id: b.id, name: boxTitle(b) } : null, admin, person.id, b ? undefined : 'Kept out to issue or batch now'); setMade(r?.made ?? []); setSaid(b ? `In ${boxTitle(b)}` : 'Kept out to issue or batch now'); })}>{!to ? 'Choose the box' : `${b ? `In ${boxTitle(b)}` : 'Keep out'} · Admin PIN`}</Button>{adminEl}</div>;
}

export default function AfterLab({ h, close }: { h: Handover; close: () => void }) {
  const { floor } = useFloor(); const { board, refresh } = usePolish(); const { person, can } = useSession(); const { gate, pinEl } = usePinGate({ allowOther: true }); const [boiled, setBoiled] = useState(false);
  const [grading, setGrading] = useState(false); const markable = (h.pieces ?? []).flatMap((p) => (p.id ? [{ id: p.id, no: p.no }] : []));
  const [name] = useLotTexts([handLot(h)], 'the pieces'); const nos = new Set((h.pieces ?? []).map((p) => p.no)); const no = (h.pieces ?? []).find((p) => p.batch_no)?.batch_no;
  const whole = (h.pieces ?? []).some((p) => p.type === 'chocolate');
  const b = (floor?.batches ?? []).find((x) => (no && x.batch_no === no) || (x.cells ?? []).some((c) => nos.has(c.piece_no)) || (whole && !!x.last_cycle?.chocolate?.chocolate_no && nos.has(x.last_cycle.chocolate.chocolate_no))) ?? null;
  const kind = h.kind === 'polish_return' ? 'polish_return' as const : 'laser_return' as const; const jobId = h.polish_send?.job_id; const acid = kind === 'polish_return' && !boiled && !!jobId && (board?.acid_pending ?? []).some((j) => j.id === jobId);
  const at = b?.route?.at; const rest = b && (at === 'polish' ? kind === 'polish_return' : at === 'laser' && kind === 'laser_return') ? (at === 'polish' ? b.route?.polish_job?.cells?.length || 1 : 1) : 0;
  const items = h.send?.items ?? []; const sliced = new Set(items.filter((x) => x.role === 'child_plate').map((x) => x.cell_no ?? null));
  const faced = !!b?.last_cycle?.chocolate?.faced || !!items.length && !polishStop(h.send?.processes, items.map((x) => ({ b: Number(x.before) || null, a: Number(x.after) || null, cut: x.type === 'block' && sliced.has(x.cell_no ?? null) })));
  const { say, steps } = nextSteps({ kind, faced, whole, rest, acid, batch: b, loose: !b }, can);
  return (
    <section aria-label="What next?" role="status" className="space-y-3 rounded-2xl border-2 border-emerald-600 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="font-semibold">What next?</h2><p className="break-words text-sm text-slate-700">{name} is with you now. {say}</p></div>
        <button type="button" onClick={close} aria-label="Close" className="-mr-1 -mt-1 h-11 w-11 shrink-0 text-xl text-slate-600">×</button></div>
      <WhichBox h={h} whole={whole} state={kind === 'polish_return' || faced ? 'ready' : 'rough'} />
      {!whole && markable.length > 0 && can('floor.start_cycle') && <Button full kind="secondary" onClick={() => setGrading(true)}>Mark OK / REJECT pieces</Button>}
      {grading && <GradeLot pieces={markable} close={() => setGrading(false)} />}
      {acid && person && <Button full onClick={() => gate(`Acid boiling done · ${name}`, async (who) => { await act('acid.boil', { id: uuid(), job_id: jobId, receiver_id: who.id }, person.id); setBoiled(true); void refresh(true); })}>Acid boiling done · PIN</Button>}
      {steps.map((s, k) => <Button key={s.href + s.label} full kind={k ? 'secondary' : 'primary'} href={s.href}>{s.label}</Button>)}
      <button type="button" onClick={close} className="min-h-11 w-full text-sm font-medium text-slate-700 underline">Keep it in the Lab Office Vault</button>
      {pinEl}
    </section>);
}
