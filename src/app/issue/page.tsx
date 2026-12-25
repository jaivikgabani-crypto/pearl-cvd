'use client';
// Issue slip (owner 05-12-2026): what was given to the owner, piece by piece with all its details. Print it or save it as PDF.
import { PeCode } from '@/components/PeCode';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { usePinGate } from '@/components/SignOff';
import { Button, Empty, Loading, Page } from '@/components/ui';
import { act } from '@/lib/floor';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { printDoc } from '@/lib/print';

type SlipPiece = { piece_no: string; code: string | null; batch_no: string | null; cell_no: number | null; weight: number | null; length: number | null; width: number | null;
  height: number | null; color: string | null; stress: string | null; grade: string | null; note: string | null; cycles: number | null; start_height: number | null };
type Slip = { id: string; issue_no: string; issued_at: string; status: string; received_by: string | null; notes: string | null; pieces_count: number; weight: number | null;
  cancelled_at: string | null; cancel_reason: string | null; cancelled_by: string | null;
  owner: { name: string; mobile: string | null; address: string | null; gstin: string | null }; issued_by: string | null;
  site: { name: string; company: string | null; address: string | null; gstin: string | null } | null; pieces: SlipPiece[] };
const f2 = (v: number | null | undefined) => (v == null ? '—' : Number(v).toFixed(2));

function SlipInner() {
  const id = useSearchParams().get('id') ?? ''; const { online, person, can } = useSession(); const router = useRouter(); const { gate, pinEl } = usePinGate();
  const [asking, setAsking] = useState(false); const [reason, setReason] = useState('');
  const [slip, setSlip] = useState<Slip | null | undefined>(undefined); const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!online || !id) return;
    let stop = false;
    void supabase().rpc('owner_issue_slip', { p_id: id }).then(({ data }) => {
      if (stop) return;
      if (data) setSlip(data as Slip);
      else if (tries < 20) setTimeout(() => { if (!stop) setTries((t) => t + 1); }, 2000);   // just issued on this phone: wait for it to reach the server
      else setSlip(null);
    });
    return () => { stop = true; };
  }, [id, online, tries]);

  if (!id) return <Page back title="Issue slip"><Empty>No slip chosen. Open it from Final pieces → Issue slips.</Empty></Page>;
  if (!online && !slip) return <Page back title="Issue slip"><Empty>The slip needs internet. The issue is saved on this phone and will be sent.</Empty></Page>;
  if (slip === undefined) return <Page back title="Issue slip"><p className="text-slate-500">{tries ? 'Sending the issue… the slip opens when it is saved.' : 'Loading…'}</p></Page>;
  if (slip === null) return <Page back title="Issue slip"><Empty>Slip not found.</Empty></Page>;
  const when = new Date(slip.issued_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return (
    <Page wide title={slip.issue_no} sub={`${slip.owner.name} · ${when}`}
      action={<span className="no-print flex gap-2"><Button kind="ghost" onClick={() => router.push('/final')}>Final</Button><Button onClick={() => void printDoc({ name: `Issue ${slip.issue_no}`, w: 210, h: 297, margin: 10, pages: '.slip' })}>Print / PDF</Button></span>}>
      <article className="slip space-y-4 rounded-2xl bg-white p-4 shadow-sm print:p-0 print:shadow-none">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
          <div className="flex items-start gap-3"><img src="/logo.svg" alt="Pearl Exim" width={1340} height={1230} className="h-24 w-auto shrink-0" /><div><p className="text-lg font-bold">{slip.site?.company ?? 'Pearl Exim'}</p>
            <p className="text-sm text-slate-600">{[slip.site?.name, slip.site?.address].filter(Boolean).join(' · ')}{slip.site?.gstin ? ` · GSTIN ${slip.site.gstin}` : ''}</p></div></div>
          <div className="text-right"><p className="text-xl font-bold">Issue to owner</p><p className="font-mono">{slip.issue_no}</p><p className="text-sm text-slate-600">{when}</p>
            {slip.status === 'cancelled' && <p className="font-bold text-red-700">CANCELLED</p>}</div>
        </div>
        {slip.status === 'cancelled' && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800" role="alert">Cancelled{slip.cancelled_at ? ` ${new Date(slip.cancelled_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}{slip.cancelled_by ? ` by ${slip.cancelled_by}` : ''}: {slip.cancel_reason}. The pieces are ready to issue again.</p>}
        <div className="grid gap-2 text-sm sm:grid-cols-3">
          <div><span className="text-slate-500">Owner</span><p className="font-semibold">{slip.owner.name}</p>{slip.owner.mobile && <p>{slip.owner.mobile}</p>}{slip.owner.address && <p>{slip.owner.address}</p>}</div>
          <div><span className="text-slate-500">Received by</span><p className="font-semibold">{slip.received_by ?? '—'}</p></div>
          <div><span className="text-slate-500">Issued by</span><p className="font-semibold">{slip.issued_by ?? '—'}</p></div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <thead><tr className="border-b-2 border-slate-300 text-left text-xs uppercase text-slate-500">
              <th className="py-1.5 pr-2">#</th><th className="pr-2">Piece</th><th className="pr-2">Batch · cell</th><th className="pr-2 text-right">Weight ct</th>
              <th className="pr-2 text-right">L × W × H mm</th><th className="pr-2">Colour</th><th className="pr-2">Stress</th><th className="pr-2">Grade</th><th>Note</th></tr></thead>
            <tbody>{slip.pieces.map((p, k) => (
              <tr key={k} className="border-b border-slate-100 align-top">
                <td className="py-1.5 pr-2 tabular-nums">{k + 1}</td>
                <td className="pr-2"><PeCode no={p.piece_no} /></td>
                <td className="pr-2"><PeCode no={p.batch_no} hint={{ kind: 'batch' }} />{p.cell_no != null ? ` · ${p.cell_no}` : ''}<span className="block text-xs text-slate-500">{p.cycles ? `${p.cycles} cycle${p.cycles > 1 ? 's' : ''}` : ''}{p.start_height != null ? ` · from ${f2(p.start_height)} mm` : ''}</span></td>
                <td className="pr-2 text-right font-semibold tabular-nums">{f2(p.weight)}</td>
                <td className="pr-2 text-right tabular-nums">{f2(p.length)} × {f2(p.width)} × {f2(p.height)}</td>
                <td className="pr-2">{p.color ?? '—'}</td><td className="pr-2">{p.stress ?? '—'}</td><td className="pr-2">{p.grade ?? '—'}</td><td>{p.note ?? ''}</td>
              </tr>))}</tbody>
            <tfoot><tr className="border-t-2 border-slate-300 font-bold"><td className="py-1.5" colSpan={3}>Total {slip.pieces_count} pcs</td><td className="pr-2 text-right tabular-nums">{f2(slip.weight)}</td><td colSpan={5} /></tr></tfoot>
          </table>
        </div>
        {slip.notes && <p className="text-sm"><span className="text-slate-500">Note: </span>{slip.notes}</p>}
        <div className="grid grid-cols-2 gap-8 pt-10 text-sm">
          <div className="border-t border-slate-400 pt-1">Issued by{slip.issued_by ? ` · ${slip.issued_by}` : ''}</div>
          <div className="border-t border-slate-400 pt-1">Received by{slip.received_by ? ` · ${slip.received_by}` : ''}</div>
        </div>
      </article>
      {slip.status === 'issued' && person && can('owner.issue') && (
        <section className="no-print rounded-2xl bg-white p-4 shadow-sm">
          {!asking ? <Button kind="ghost" onClick={() => setAsking(true)}>Cancel this issue…</Button> : (
            <div className="space-y-2">
              <p className="text-sm text-slate-600">Cancel only a wrong issue. The slip stays, marked CANCELLED; the pieces become ready to issue again.</p>
              <input autoFocus aria-label="Cancel reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why? e.g. wrong owner" className="h-12 w-full rounded-xl border border-slate-300 px-3" />
              <div className="flex gap-2">
                <Button kind="danger" disabled={!reason.trim()} onClick={() => gate(`Cancel ${slip.issue_no}`, async () => {
                  await act('owner.cancel', { issue_id: slip.id, reason: reason.trim(), issue_no: slip.issue_no }, person.id);
                  setAsking(false); setReason(''); setTimeout(() => setTries((t) => t + 1), 2500);
                })}>Cancel issue · PIN</Button>
                <Button kind="ghost" onClick={() => { setAsking(false); setReason(''); }}>Keep it</Button>
              </div>
            </div>)}
        </section>)}
      {pinEl}
    </Page>);
}

export default function IssuePage() { return <Suspense fallback={<Loading text="Loading…" />}><SlipInner /></Suspense>; }
