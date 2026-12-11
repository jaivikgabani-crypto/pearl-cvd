'use client';
// "To receive" (owner 11-12-2026): stock handed to me waits here until I confirm with my PIN that I have it,
// or say "Not received" with a reason (the stock then goes back to the sender). Below: what others still have to confirm.
import { useState } from 'react';
import { BatchName, Button, Card, Empty, Page, Pill, Section } from '@/components/ui';
import { usePinGate } from '@/components/SignOff';
import { act } from '@/lib/floor';
import { type Handover, type HandoverPiece, KIND_LABEL, useHandovers } from '@/lib/handover';
import { useSession } from '@/lib/session';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const pcs = (n: number) => `${n} ${n === 1 ? 'pc' : 'pcs'}`;
const ct = (v: number | null | undefined) => (v == null ? null : `${Number(v).toFixed(2)} ct`);
const size = (x: HandoverPiece) => (x.length && x.width ? `${x.length} × ${x.width}${x.height ? ` × ${x.height}` : ''} mm` : x.height ? `H ${x.height} mm` : null);
const TYPE: Record<HandoverPiece['type'], string> = { chocolate: 'Chocolate', block: 'Block', seed: 'Seed' };
/** "1 chocolate · 44.40 ct" — the amount the receiver says they have */
const amount = (h: Handover) => [pcs(h.count ?? h.pieces?.length ?? 0), ct(h.total_ct)].filter(Boolean).join(' · ');

// one row per piece: what the receiver checks against what is in their hand (owner 11-12-2026)
function PieceRow({ x }: { x: HandoverPiece }) {
  // machine + run name is the title of a chocolate or piece (owner 10-12-2026); its number and code go on the line under it
  const titled = !!(x.machine || x.run);
  const no = <>{x.no}{x.code && x.code !== x.no ? <span className="ml-1 font-mono">{x.code}</span> : null}</>;
  return (
    <li className="flex items-start justify-between gap-3 py-2">
      <div className="min-w-0">
        <div className="font-semibold">{titled ? <BatchName machine={x.machine} run={x.run} asTitle /> : no}</div>
        {titled && <div className="text-sm text-slate-700">{no}</div>}
        <div className="text-sm text-slate-600">{[TYPE[x.type], x.inside ? `${x.inside} pcs inside` : null, x.cell_no ? `cell ${x.cell_no}` : null, size(x), x.batch_no ? `batch ${x.batch_no}` : null].filter(Boolean).join(' · ')}</div>
      </div>
      <div className="shrink-0 text-right font-semibold tabular-nums">{ct(x.weight) ?? <span className="text-sm font-normal text-slate-500">not weighed</span>}</div>
    </li>);
}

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
        <Pill tone="amber">{pcs(h.count ?? p.length)}</Pill>
      </div>
      {p.length > 0 && <ul className="mt-2 divide-y divide-slate-100 border-y border-slate-100" aria-label="Pieces">{p.map((x, k) => <PieceRow key={`${x.no}-${k}`} x={x} />)}</ul>}
      <div className="mt-2 flex justify-between text-sm font-semibold"><span>Total</span><span className="tabular-nums">{amount(h)}</span></div>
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
    <Page title="To receive" sub="Check each piece and its carats, then confirm">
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
                  <div className="mt-3 grid gap-2">
                    <Button big onClick={() => gate(`I have received ${amount(h)}`, async () => { await act('handover.confirm', { id: h.id, ref_no: h.ref_no }, person.id); })}>
                      I have received {amount(h)}</Button>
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
