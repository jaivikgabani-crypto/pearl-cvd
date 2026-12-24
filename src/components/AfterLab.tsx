'use client';
// "What next?" (owner 24-12-2026): right after the Lab took a lot back from the laser or polish, the usual next step is one tap away.
import { useState } from 'react';
import { usePinGate } from '@/components/SignOff';
import { Button } from '@/components/ui';
import { handLot, useLotTexts } from '@/components/LotTitle';
import { act, useFloor } from '@/lib/floor';
import type { Handover } from '@/lib/handover';
import { facedBy } from '@/lib/lotCard';
import { uuid } from '@/lib/outbox';
import { nextSteps } from '@/lib/passes';
import { usePolish } from '@/lib/polish';
import { useSession } from '@/lib/session';

export default function AfterLab({ h, close }: { h: Handover; close: () => void }) {
  const { floor } = useFloor(); const { board, refresh } = usePolish(); const { person, can } = useSession(); const { gate, pinEl } = usePinGate({ allowOther: true }); const [boiled, setBoiled] = useState(false);
  const [name] = useLotTexts([handLot(h)], 'the pieces'); const nos = new Set((h.pieces ?? []).map((p) => p.no)); const no = (h.pieces ?? []).find((p) => p.batch_no)?.batch_no;
  const whole = (h.pieces ?? []).some((p) => p.type === 'chocolate');
  const b = (floor?.batches ?? []).find((x) => (no && x.batch_no === no) || x.cells.some((c) => nos.has(c.piece_no)) || (whole && !!x.last_cycle?.chocolate?.chocolate_no && nos.has(x.last_cycle.chocolate.chocolate_no))) ?? null;
  const kind = h.kind === 'polish_return' ? 'polish_return' as const : 'laser_return' as const; const jobId = h.polish_send?.job_id; const acid = kind === 'polish_return' && !boiled && !!jobId && (board?.acid_pending ?? []).some((j) => j.id === jobId);
  const at = b?.route?.at; const rest = b && (at === 'polish' ? kind === 'polish_return' : at === 'laser' && kind === 'laser_return') ? (at === 'polish' ? b.route?.polish_job?.cells.length ?? 1 : 1) : 0;
  const faced = facedBy(h.send?.processes) || !!b?.last_cycle?.chocolate?.faced || !!h.send?.items.length && h.send.items.every((x) => Number(x.before) > Number(x.after));
  const { say, steps } = nextSteps({ kind, faced, whole, rest, acid, batch: b, loose: !b }, can);
  return (
    <section aria-label="What next?" role="status" className="space-y-3 rounded-2xl border-2 border-emerald-600 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="font-semibold">What next?</h2><p className="break-words text-sm text-slate-700">{name} is with you now. {say}</p></div>
        <button type="button" onClick={close} aria-label="Close" className="-mr-1 -mt-1 h-11 w-11 shrink-0 text-xl text-slate-600">×</button></div>
      {acid && person && <Button full onClick={() => gate(`Acid boiling done · ${name}`, async (who) => { await act('acid.boil', { id: uuid(), job_id: jobId, receiver_id: who.id }, person.id); setBoiled(true); void refresh(true); })}>Acid boiling done · PIN</Button>}
      {steps.map((s, k) => <Button key={s.href + s.label} full kind={k ? 'secondary' : 'primary'} href={s.href}>{s.label}</Button>)}
      <button type="button" onClick={close} className="min-h-11 w-full text-sm font-medium text-slate-700 underline">Keep it in the Lab Office Vault</button>
      {pinEl}
    </section>);
}
