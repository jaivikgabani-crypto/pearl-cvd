'use client';
import { useEffect, useState } from 'react';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { jobName } from '@/lib/batchName';
import { csvCell } from '@/lib/csv';

interface G { operation: string; to: string; piece_type: string; pieces: number; in: number; out: number }
interface J { job_no: string; operation: string; status: string; issued_at: string; to: string; outside: boolean; machines?: string[]; pieces: number; in: number | null; out: number | null; loss: number | null; loss_pct: number | null; charge: number | null; challan_no: string | null; names?: { machine: string | null; run: string | null }[] }
const day = (d: Date) => new Date(+d + 19_800_000).toISOString().slice(0, 10);   // the factory's day (IST)
const t = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' });

export default function LossReport() {
  const { online } = useSession();
  const [from, setFrom] = useState(day(new Date(Date.now() - 30 * 86400e3))); const [to, setTo] = useState(day(new Date()));
  const [data, setData] = useState<{ jobs: J[]; by_group: G[] } | null>(null);
  useEffect(() => { if (online) void supabase().rpc('laser_loss_report', { p_from: from, p_to: to }).then(({ data: d }) => setData(d as typeof data)); }, [from, to, online]);
  if (!online) return <p>The loss report needs internet.</p>;
  const csv = 'job,operation,status,issued,to,outside,machines,pieces,in_ct,out_ct,loss_ct,loss_pct,charge,challan\n' + (data?.jobs ?? []).map((j) =>
    [j.job_no, j.operation, j.status, t(j.issued_at), j.to, j.outside, (j.machines ?? []).join(' + '), j.pieces, j.in, j.out, j.loss, j.loss_pct, j.charge, j.challan_no].map(csvCell).join(',')).join('\n');
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm">From<input type="date" className="mt-1 block h-11 rounded-xl border border-slate-300 px-2" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-sm">To<input type="date" className="mt-1 block h-11 rounded-xl border border-slate-300 px-2" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <a className="flex h-11 items-center rounded-xl border border-slate-300 bg-white px-4" download={`laser_loss_${from}_${to}.csv`} href={`data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`}>Excel (CSV)</a>
      </div>
      <div className="overflow-x-auto rounded-2xl bg-white shadow-sm"><table className="w-full text-sm">
        <thead><tr className="text-left text-slate-500"><th className="p-2">Operation</th><th>Operator / party</th><th>Piece</th><th className="text-right">Pcs</th><th className="text-right">In ct</th><th className="text-right">Out ct</th><th className="p-2 text-right">Loss</th></tr></thead>
        <tbody>{(data?.by_group ?? []).map((g, i) => <tr key={i} className="border-t border-slate-100"><td className="p-2">{g.operation}</td><td>{g.to}</td><td>{g.piece_type}</td><td className="text-right">{g.pieces}</td>
          <td className="text-right">{g.in}</td><td className="text-right">{g.out}</td><td className="p-2 text-right font-semibold">{(g.in - g.out).toFixed(3)} ({g.in ? (((g.in - g.out) * 100) / g.in).toFixed(1) : 0}%)</td></tr>)}
          {!data?.by_group.length && <tr><td className="p-3 text-slate-500" colSpan={7}>No received laser work in this period.</td></tr>}</tbody></table></div>
      <ul className="divide-y divide-slate-100 rounded-2xl bg-white text-sm shadow-sm">{(data?.jobs ?? []).map((j) => (
        <li key={j.job_no} className="flex flex-wrap justify-between gap-2 p-2"><span><b>{jobName(j.names, 'Loose pieces')}</b><span className="text-xs text-slate-500"> · {j.job_no}</span> · {j.operation} · {j.to}{j.machines?.length ? ` · ${j.machines.join(' + ')}` : ''} · {j.pieces} pcs · {t(j.issued_at)}</span>
          <span className="text-slate-600">{j.in ?? '—'} → {j.out ?? '—'} ct · loss {j.loss ?? '—'} ({j.loss_pct ?? '—'}%){j.charge ? ` · ₹${j.charge}` : ''} · {j.status}</span></li>))}</ul>
    </div>
  );
}
