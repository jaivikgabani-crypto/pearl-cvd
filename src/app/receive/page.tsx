'use client';
// "To receive" (owner 11-12-2026): stock handed to me waits here until I confirm with my PIN that I have it,
// or say "Not received" with a reason (the stock then goes back to the sender). Below: what others still have to confirm.
import { useState } from 'react';
import { Button, Card, Empty, Page, Pill, Section } from '@/components/ui';
import { usePinGate } from '@/components/SignOff';
import { act } from '@/lib/floor';
import { type Handover, KIND_LABEL, useHandovers } from '@/lib/handover';
import { useSession } from '@/lib/session';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const pcs = (n: number) => `${n} ${n === 1 ? 'pc' : 'pcs'}`;

function Item({ h, children }: { h: Handover; children?: React.ReactNode }) {
  const p = h.pieces ?? [];
  return (
    <Card>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-semibold">{KIND_LABEL[h.kind]}{h.ref_no ? ` · ${h.ref_no}` : ''}</div>
          <div className="text-sm text-slate-600">{h.mine ? `From ${h.from ?? 'someone'}` : `${h.from ?? 'Someone'} → ${h.to ?? '?'}`} · {when(h.sent_at)}</div>
          {h.what && <div className="text-sm text-slate-600">{h.what}</div>}
        </div>
        <Pill tone="amber">{pcs(p.length)}</Pill>
      </div>
      {p.length > 0 && <div className="mt-2 break-words font-mono text-sm text-slate-700">{p.slice(0, 30).join(', ')}{p.length > 30 ? ` … +${p.length - 30}` : ''}</div>}
      {children}
    </Card>);
}

export default function Receive() {
  const { person } = useSession();
  const { handovers, mine, others } = useHandovers();
  const { gate, pinEl } = usePinGate();
  const [rejecting, setRejecting] = useState<string | null>(null); const [why, setWhy] = useState('');
  if (!person) return null;
  return (
    <Page title="To receive" sub="Confirm with your PIN that the stock is with you">
      <Section title={`For me${mine.length ? ` (${mine.length})` : ''}`}>
        {!handovers ? <Empty>Loading…</Empty> : !mine.length ? <Empty>Nothing waiting for you.</Empty> : (
          <div className="grid gap-3">
            {mine.map((h) => (
              <Item key={h.id} h={h}>
                {rejecting === h.id ? (
                  <div className="mt-3 grid gap-2">
                    <label className="text-sm font-medium" htmlFor={`why-${h.id}`}>Why not received?</label>
                    <input id={`why-${h.id}`} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="e.g. 2 pieces missing, wrong job"
                      className="min-h-12 rounded-xl border border-slate-300 px-3" />
                    <div className="grid grid-cols-2 gap-2">
                      <Button kind="secondary" onClick={() => { setRejecting(null); setWhy(''); }}>Back</Button>
                      <Button kind="danger" disabled={!why.trim()} onClick={() => gate(`Not received ${h.ref_no ?? ''}`.trim(), async () => {
                        await act('handover.reject', { id: h.id, ref_no: h.ref_no, reason: why.trim() }, person.id); setRejecting(null); setWhy('');
                      })}>Not received</Button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
                    <Button big onClick={() => gate(`Received ${h.ref_no ?? ''}`.trim(), async () => { await act('handover.confirm', { id: h.id, ref_no: h.ref_no }, person.id); })}>
                      I have received it</Button>
                    <Button kind="secondary" onClick={() => { setRejecting(h.id); setWhy(''); }}>Not received</Button>
                  </div>)}
              </Item>))}
          </div>)}
      </Section>
      {others.length > 0 && (
        <Section title={`Waiting for others (${others.length})`}>
          <p className="mb-2 text-sm text-slate-500">The next step for these is blocked until the person confirms on their own phone.</p>
          <div className="grid gap-3">{others.map((h) => <Item key={h.id} h={h} />)}</div>
        </Section>)}
      {pinEl}
    </Page>);
}
