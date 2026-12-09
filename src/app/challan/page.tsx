'use client';
// Delivery challan for job work (owner 09-12-2026: "if stock is issued for process, an option to print a challan").
// /challan?type=laser|polish&ids=<job id>,<job id>  — one challan per job, printed one after the other (A4).
// Just issued on this phone: waits until the job reaches the server, like the owner issue slip.
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Button, Empty, Page } from '@/components/ui';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type Piece = { piece_no: string; type: string; cell_no?: number | null; side?: string | null; weight: number | null; length: number | null; width: number | null; height: number | null };
type Job = { id: string; job_no: string | null; challan_no: string | null; issued_at: string; status: string; process: string; outside: boolean;
  to: { name: string; mobile?: string | null; address?: string | null; gstin?: string | null } | null; issued_by: string | null; taken_by: string | null;
  rate: number | null; rate_basis: string | null; notes: string | null; batch_no: string | null; pieces: Piece[] };
type Data = { type: 'laser' | 'polish'; site: { name: string; company: string | null; address: string | null; gstin: string | null } | null; jobs: Job[] };
const f2 = (v: number | null | undefined) => (v == null ? '—' : Number(v).toFixed(2));
const dims = (p: Piece) => (p.length || p.width || p.height ? `${f2(p.length)}×${f2(p.width)}×${f2(p.height)}` : '—');

function ChallanInner() {
  const sp = useSearchParams(); const router = useRouter(); const { online } = useSession();
  const type = sp.get('type') === 'polish' ? 'polish' : 'laser'; const ids = (sp.get('ids') ?? '').split(',').filter(Boolean); const back = sp.get('back') ?? `/${type}`;
  const [d, setD] = useState<Data | null | undefined>(undefined); const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!online || !ids.length) return;
    let stop = false;
    void supabase().rpc('process_challan', { p_type: type, p_ids: ids }).then(({ data }) => {
      if (stop) return;
      const got = data as Data | null;
      if (got && got.jobs.length >= ids.length) setD(got);
      else if (tries < 20) { if (got?.jobs.length) setD(got); setTimeout(() => { if (!stop) setTries((t) => t + 1); }, 2000); }   // just issued: wait for it to reach the server
      else setD(got && got.jobs.length ? got : null);
    });
    return () => { stop = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- ids comes from the address
  }, [sp, online, tries]);

  const title = 'Challan';
  if (!ids.length) return <Page back title={title}><Empty>No job chosen.</Empty></Page>;
  if (!online && !d) return <Page back title={title}><Empty>The challan needs internet. The issue is saved on this phone and will be sent.</Empty></Page>;
  if (d === undefined) return <Page back title={title}><p className="text-slate-500">{tries ? 'Sending the issue… the challan opens when it is saved.' : 'Loading…'}</p></Page>;
  if (d === null) return <Page back title={title}><Empty>Challan not found.</Empty></Page>;
  const waiting = ids.length - d.jobs.length;
  return (
    <Page wide title={d.jobs.length === 1 ? `Challan ${d.jobs[0].challan_no ?? d.jobs[0].job_no ?? ''}` : `${d.jobs.length} challans`} sub={type === 'laser' ? 'Laser job work' : 'Polish job work'}
      action={<span className="no-print flex gap-2"><Button kind="ghost" onClick={() => router.push(back)}>Done</Button><Button onClick={() => window.print()}>Print / PDF</Button></span>}>
      <style>{'@media print { header, nav, .no-print { display: none !important } @page { size: A4; margin: 10mm } .challan { break-after: page } .challan:last-child { break-after: auto } }'}</style>
      {waiting > 0 && <p className="no-print mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900" role="status">{waiting} more job{waiting === 1 ? ' is' : 's are'} still being sent; open the challan again in a minute.</p>}
      <div className="space-y-6">
        {d.jobs.map((j) => {
          const when = new Date(j.issued_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
          const ct = j.pieces.reduce((s, p) => s + (Number(p.weight) || 0), 0);
          return (
            <article key={j.id} className="challan space-y-4 rounded-2xl bg-white p-4 shadow-sm print:rounded-none print:p-0 print:shadow-none">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
                <div><p className="text-lg font-bold">{d.site?.company ?? 'Pearl CVD'}</p>
                  <p className="text-sm text-slate-600">{[d.site?.name, d.site?.address].filter(Boolean).join(' · ')}{d.site?.gstin ? ` · GSTIN ${d.site.gstin}` : ''}</p></div>
                <div className="sm:text-right"><p className="text-xl font-bold">Delivery challan</p><p className="text-sm text-slate-600">for job work · not for sale</p>
                  <p className="font-mono">{j.challan_no ?? j.job_no ?? '—'}</p>{j.challan_no && j.job_no && <p className="text-xs text-slate-500">Job {j.job_no}</p>}<p className="text-sm text-slate-600">{when}</p></div>
              </div>
              <div className="grid gap-3 text-sm sm:grid-cols-3">
                <div><span className="text-slate-500">Sent to</span><p className="font-semibold">{j.to?.name ?? '—'}{j.outside ? '' : ' (in-house)'}</p>
                  {j.to?.mobile && <p>{j.to.mobile}</p>}{j.to?.address && <p>{j.to.address}</p>}{j.to?.gstin && <p>GSTIN {j.to.gstin}</p>}</div>
                <div><span className="text-slate-500">Process</span><p className="font-semibold">{j.process}</p>{j.batch_no && <p>Batch {j.batch_no}</p>}
                  {j.rate != null && <p>Rate {j.rate} {j.rate_basis === 'per_piece' ? 'per piece' : 'per ct'}</p>}</div>
                <div><span className="text-slate-500">Given by · taken by</span><p className="font-semibold">{j.issued_by ?? '—'} · {j.taken_by ?? '—'}</p>
                  {j.status === 'cancelled' && <p className="font-bold text-red-700">CANCELLED</p>}</div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead><tr className="border-b-2 border-slate-300 text-left text-xs uppercase text-slate-500">
                    <th className="py-1.5 pr-2">#</th><th className="pr-2">Piece</th>{d.type === 'polish' && <th className="pr-2">Cell · side</th>}
                    <th className="pr-2 text-right">Weight ct</th><th className="text-right">L×W×H mm</th></tr></thead>
                  <tbody>{j.pieces.map((p, k) => (
                    <tr key={`${p.piece_no}-${k}`} className="border-b border-slate-100">
                      <td className="py-1.5 pr-2 tabular-nums">{k + 1}</td><td className="pr-2"><b>{p.piece_no}</b> <span className="text-xs text-slate-500">{p.type}</span></td>
                      {d.type === 'polish' && <td className="pr-2">{p.cell_no ?? '—'} · {p.side === 'both' ? 'both' : p.side === 'seed' ? 'seed' : 'growth'}</td>}
                      <td className="pr-2 text-right tabular-nums">{f2(p.weight)}</td><td className="whitespace-nowrap text-right text-xs tabular-nums sm:text-sm">{dims(p)}</td></tr>))}</tbody>
                  <tfoot><tr className="border-t-2 border-slate-300 font-semibold"><td className="py-1.5" colSpan={d.type === 'polish' ? 3 : 2}>{j.pieces.length} piece{j.pieces.length === 1 ? '' : 's'}</td>
                    <td className="pr-2 text-right tabular-nums">{ct > 0 ? ct.toFixed(2) : '—'}</td><td /></tr></tfoot>
                </table>
              </div>
              {j.notes && <p className="text-sm"><span className="text-slate-500">Remarks:</span> {j.notes}</p>}
              <div className="grid grid-cols-2 gap-8 pt-10 text-sm">
                <div className="border-t border-slate-400 pt-1">Issued by (signature)</div><div className="border-t border-slate-400 pt-1 text-right">Received by (signature)</div>
              </div>
            </article>);
        })}
      </div>
    </Page>
  );
}

export default function ChallanPage() { return <Suspense><ChallanInner /></Suspense>; }
