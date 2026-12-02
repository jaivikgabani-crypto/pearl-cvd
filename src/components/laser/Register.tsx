'use client';
import { useEffect, useState } from 'react';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

/* eslint-disable @typescript-eslint/no-explicit-any -- laser_register report rows */
const dt = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: '2-digit', hour: 'numeric', minute: '2-digit', hour12: true }) : '');

/** Lab ↔ Laser register (owner 02-12-2026): the same columns as the book, filled from the PIN signatures. */
export default function Register() {
  const { online } = useSession(); const [days, setDays] = useState(7); const [rows, setRows] = useState<any[] | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (!online) return; setRows(null); void supabase().rpc('laser_register', { p_days: days }).then(({ data, error }) => (error ? setErr(error.message) : setRows(data as any[]))); }, [days, online]);
  if (!online) return <p className="text-slate-600">The register needs internet.</p>;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <select className="h-11 rounded-xl border border-slate-300 bg-white px-3" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period">
          {[1, 7, 30, 90].map((d) => <option key={d} value={d}>{d === 1 ? 'Today' : `${d} days`}</option>)}</select>
        <button onClick={() => window.print()} className="ml-auto h-11 rounded-xl border border-slate-300 bg-white px-4 font-medium">Print</button>
      </div>
      {err && <p className="text-red-600">{err}</p>}
      {!rows && !err && <p className="text-slate-500">Loading…</p>}
      {rows && rows.length === 0 && <p className="text-slate-500">Nothing issued in this period.</p>}
      {rows && rows.length > 0 && (
        <div className="overflow-x-auto rounded-2xl bg-white shadow-sm">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-100 text-left text-xs text-slate-600"><tr>
              <th className="px-2 py-2">Date &amp; time</th><th className="px-2">Lot no &amp; total pcs</th><th className="px-2">Process</th>
              <th className="px-2">Laser (takes)</th><th className="px-2">Lab (hands over)</th><th className="px-2">Laser (returns)</th><th className="px-2">Lab (receives)</th></tr></thead>
            <tbody className="divide-y divide-slate-200 align-top">{rows.map((j) => {
              const lots: any[] = j.lots ?? []; const back = lots.filter((l) => l.status === 'received').length;
              return (
                <tr key={j.id}>
                  <td className="whitespace-nowrap px-2 py-2">{dt(j.issued_at)}<span className="block text-xs text-slate-400">{j.job_no}</span></td>
                  <td className="px-2 py-2">{lots.map((l, i) => <div key={i} className="whitespace-nowrap"><b>{l.lot ?? l.piece_no}</b>{l.lot_pcs ? ` (${l.lot_pcs} pcs)` : ''}{l.lot ? <span className="text-xs text-slate-400"> {l.piece_no}</span> : ''}</div>)}
                    <span className="text-xs text-slate-500">{j.pcs} {j.pcs === 1 ? 'piece' : 'pieces'}</span></td>
                  <td className="px-2 py-2">{(j.processes ?? [j.operation === 'pkt' ? 'Separate' : 'Facing']).join(', ')}</td>
                  <td className="whitespace-nowrap px-2 py-2">{j.laser_in ?? j.to}{j.outside ? <span className="block text-xs text-slate-400">outside</span> : ''}</td>
                  <td className="whitespace-nowrap px-2 py-2">{j.lab_out}</td>
                  <td className="whitespace-nowrap px-2 py-2">{lots.filter((l) => l.status === 'received').map((l, i) => <div key={i}>{l.laser_out ?? (j.outside ? j.to : '—')}</div>)}</td>
                  <td className="whitespace-nowrap px-2 py-2">{lots.filter((l) => l.status === 'received').map((l, i) => <div key={i}>{l.lab_in ?? '—'} <span className="text-xs text-slate-500">{dt(l.received_at)}</span></div>)}
                    {back < lots.length && <span className={`text-xs font-semibold ${j.status === 'cancelled' ? 'text-slate-500' : 'text-amber-700'}`}>{j.status === 'cancelled' ? 'cancelled' : `${back} of ${lots.length} back`}</span>}</td>
                </tr>);
            })}</tbody>
          </table>
        </div>)}
    </div>
  );
}
