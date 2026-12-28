'use client';
// Pre-leak & post-leak history (owner 19-12-2026): PASS / FAIL, start → end Torr, 3 lap times + total, stage, operator, time; every role.
import { useEffect, useState } from 'react';
import { Loading } from '@/components/ui';
import { useSession } from '@/lib/session';
import { describeSaved, FAILED, noteText, rateU } from '@/lib/leakRules';
import { fmtSec, leakNumbers, torr } from '@/lib/sop';
import { useAnswer } from '@/lib/answer';
import { supabase } from '@/lib/supabase';

type Row = { id: string; phase: 'pre' | 'post'; result: 'pass' | 'fail'; start_torr: number; end_torr: number | null; laps: number[] | null; total_s: number | null;
  at: string; machine: string; cycle_no: number | null; run_no: string | null; by: string | null; note: string | null };
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function LeakHistory({ machineId, batchId, title = 'Leak tests', open: start = false }: { machineId?: string; batchId?: string; title?: string; open?: boolean }) {
  const { online } = useSession(); const [open, setOpen] = useState(start);
  const { data: rows, err } = useAnswer<Row[]>(open && online ? `leaks:${machineId ?? ''}:${batchId ?? ''}` : null,
    () => supabase().rpc('leak_history', { p_machine: machineId ?? null, p_batch: batchId ?? null, p_limit: 50 }), false);
  return (
    <section className="rounded-2xl bg-white p-3 shadow-sm" aria-label={title}>
      <button onClick={() => setOpen((x) => !x)} className="flex min-h-12 w-full items-center justify-between text-left font-semibold" aria-expanded={open}>
        <span>{title}</span><span aria-hidden>{open ? '▲' : '▼'}</span></button>
      {open && !online && <p className="text-sm text-slate-600">Leak history needs internet.</p>}
      {open && err && <p className="text-sm text-red-700">{err}</p>}
      {open && online && !rows && !err && <Loading text="Loading…" inline />}
      {open && rows?.length === 0 && <p className="text-sm text-slate-600">No leak tests yet.</p>}
      {open && !!rows?.length && <ul className="divide-y divide-slate-100">{rows.map((r) => {
        const laps = (r.laps ?? []).map(Number);
        return <li key={r.id} className="py-2 text-sm">
          <p className="flex flex-wrap items-center gap-2">
            <span className={`rounded-md px-1.5 py-0.5 text-xs font-semibold ${r.result === 'pass' ? 'bg-emerald-500/10 text-emerald-800' : 'bg-red-500/10 text-red-700'}`}>{r.result === 'pass' ? 'PASS' : FAILED}</span>
            <b>{r.phase === 'pre' ? 'Pre-leak' : 'Post-leak'}</b>
            <span className="tabular-nums text-slate-700">{torr(r.start_torr)} → {torr(r.end_torr)} Torr</span></p>
          <p className="tabular-nums text-slate-700">{(() => { const n = leakNumbers(r); const d = describeSaved(r); const rate = `${d.rate != null ? ` · ${rateU(d.rate)}` : ''}${d.reason ? ` · ${d.reason}` : ''}`;
            return laps.length ? `Laps (+0.0010 Torr each) ${laps.map(fmtSec).join(' · ')} = ${fmtSec(r.total_s ?? laps.reduce((a, b) => a + b, 0))}${rate}`
              : n.timed ? `Timed Δ +${torr(n.delta)} Torr in ${Math.round((n.secs ?? 0) / 6) / 10} min${rate}` : 'no lap locked'; })()}</p>
          {r.note && <p className="text-xs text-slate-600">{noteText(r.note)}</p>}
          <p className="text-xs text-slate-600">{r.machine}{r.cycle_no ? ` · cycle ${r.cycle_no}` : ' · before start'}{r.run_no ? ` · ${r.run_no}` : ''} · {r.by ?? '—'} · {when(r.at)}</p>
        </li>; })}</ul>}
    </section>);
}
