'use client';
// Owner efficiency / loss view for /laser and /polish (owner 19-12-2026, PR #3): read-only, by operator × process: turnaround hrs, carat loss %,
// height loss mm, hold / reject %, overdue count and WIP (ct or pcs) with its age. One RPC (station_efficiency), trial runs left out.
import { useEffect, useState } from 'react';
import { Loading } from '@/components/ui';
import { supabase } from '@/lib/supabase';

interface EffRow { operator: string; process: string; jobs: number; done: number; turnaround_h: number | null; loss_pct: number | null; height_loss_mm: number | null;
  hold_reject_pct: number | null; overdue: number; wip_ct: number | null; wip_pcs?: number; wip_age_h: number | null; acid_pending?: number }
const f = (v: number | null | undefined, d = 1, u = '') => (v == null ? '—' : `${Number(v).toFixed(d)}${u}`);

export default function OwnerEfficiency({ station }: { station: 'laser' | 'polish' }) {
  const [days, setDays] = useState(30); const [rows, setRows] = useState<EffRow[] | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void supabase().rpc('station_efficiency', { p_station: station, p_days: days }).then(({ data, error }) => {
      if (!live) return; if (error) setErr(error.message); else { setErr(null); setRows(((data as { rows?: EffRow[] })?.rows) ?? []); } });
    return () => { live = false; };
  }, [station, days]);
  const sum = (k: keyof EffRow) => (rows ?? []).reduce((a, r) => a + (Number(r[k]) || 0), 0);
  return (
    <section aria-label="Efficiency" className="surface space-y-3 rounded-2xl p-4">
      <div className="flex items-center justify-between gap-2"><h2 className="text-[15px] font-semibold">Efficiency & loss · read only</h2>
        <select aria-label="Period" value={days} onChange={(e) => { setRows(null); setDays(Number(e.target.value)); }} className="h-10 rounded-xl border border-slate-300 bg-white px-2 text-sm">
          {[7, 30, 90].map((d) => <option key={d} value={d}>{d} days</option>)}</select></div>
      {err ? <p className="text-sm text-red-600" role="alert">{err}</p> : !rows ? <Loading inline text="Loading…" /> : !rows.length ? <p className="text-sm text-slate-500">No jobs in this period.</p> : <>
        <p className="text-sm text-slate-600">{sum('jobs')} jobs · {sum('overdue')} overdue · WIP {station === 'laser' ? `${sum('wip_ct').toFixed(2)} ct` : `${sum('wip_pcs')} pcs`}{station === 'polish' ? ` · ${sum('acid_pending')} waiting for acid` : ''}</p>
        <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-sm tabular-nums">
          <thead className="text-xs text-slate-500"><tr><th className="py-1 pr-2">Operator · process</th><th>Jobs</th><th>Turnaround</th>{station === 'laser' && <th>Ct loss</th>}<th>H loss</th><th>Hold/rej.</th><th>Overdue</th><th>WIP · age</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{rows.map((r) => (
            <tr key={`${r.operator}|${r.process}`}><td className="py-1.5 pr-2"><b>{r.operator}</b><span className="block text-xs text-slate-500">{r.process}</span></td>
              <td>{r.done}/{r.jobs}</td><td>{f(r.turnaround_h, 1, ' h')}</td>{station === 'laser' && <td>{f(r.loss_pct, 2, ' %')}</td>}<td>{f(r.height_loss_mm, 3, ' mm')}</td>
              <td>{f(r.hold_reject_pct, 1, ' %')}</td><td className={r.overdue ? 'font-semibold text-red-700' : ''}>{r.overdue}</td>
              <td>{station === 'laser' ? f(r.wip_ct, 2, ' ct') : `${r.wip_pcs ?? 0} pcs`} · {f(r.wip_age_h, 0, ' h')}</td></tr>))}</tbody>
        </table></div></>}
    </section>);
}
