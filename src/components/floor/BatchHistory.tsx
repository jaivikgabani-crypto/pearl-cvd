'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { Loading } from '@/components/ui';
import { batchWhere, hhmm, useFloor } from '@/lib/floor';

/* eslint-disable @typescript-eslint/no-explicit-any -- machine_history rows */
/** status shown for a history row (owner 20-12-2026): "growing" only while a cycle runs on a machine. batches.status stays 'growing'
 *  between cycles (the server's "in the CVD loop"), so an ended cycle shows where the lot is now: at laser / at polish / cycle ended. */
export function historyStatus(b: { running?: boolean; status?: string; cycles?: number; last_end?: string | null }, where?: string | null): { t: string; c: string } {
  if (b.running) return { t: 'growing', c: 'bg-green-100 text-green-800' };
  if (b.status === 'completed') return { t: 'completed', c: 'bg-slate-100 text-slate-600' };
  if (where === 'At laser') return { t: 'at laser', c: 'bg-violet-100 text-violet-800' };
  if (where === 'At polish') return { t: 'at polish', c: 'bg-violet-100 text-violet-800' };
  if ((b.cycles ?? 0) > 0 || b.last_end) return { t: 'cycle ended', c: 'bg-sky-100 text-sky-800' };
  return { t: b.status === 'growing' ? 'loaded' : b.status ?? '—', c: 'bg-sky-100 text-sky-800' };
}
const d = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: '2-digit' }) : '');

/** Batch history of one machine (newest first, also Kodllin history); each row opens the Result sheet. */
export default function BatchHistory({ code }: { code: string }) {
  const { online } = useSession(); const { floor } = useFloor(); const [open, setOpen] = useState(false); const [rows, setRows] = useState<any[] | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (!open || !online || rows) return; void supabase().rpc('machine_history', { p_code: code, p_limit: 100 }).then(({ data, error }) => (error ? setErr(error.message) : setRows(data as any[]))); }, [open, online, code, rows]);
  return (
    <section className="rounded-2xl bg-white p-3 shadow-sm">
      <button onClick={() => setOpen((x) => !x)} className="flex min-h-12 w-full items-center justify-between text-left font-semibold" aria-expanded={open}>
        <span>Batch history · {code}</span><span>{open ? '▲' : '▼'}</span></button>
      {open && !online && <p className="text-sm text-slate-600">Batch history needs internet.</p>}
      {open && err && <p className="text-sm text-red-600">{err}</p>}
      {open && online && !rows && !err && <Loading text="Loading…" inline />}
      {open && rows && rows.length === 0 && <p className="text-sm text-slate-500">No batches yet.</p>}
      {open && rows && rows.length > 0 && (
        <ul className="divide-y divide-slate-100">{rows.map((b) => (
          <li key={b.batch_no}><Link href={`/result?q=${encodeURIComponent(b.batch_no)}`} className="flex min-h-14 items-center justify-between gap-2 py-2">
            <span className="min-w-0"><b>{b.batch_no}</b>{b.run_no ? <span className="text-slate-500"> · {b.run_no}</span> : ''}
              <span className="block text-xs text-slate-500">{d(b.first_start ?? b.loaded_at)}{b.last_end ? ` → ${d(b.last_end)}` : ''} · {b.pcs} pcs · {b.cycles} cycle{b.cycles === 1 ? '' : 's'}{b.hours ? ` · ${hhmm(Number(b.hours))}` : ''}{b.avg_rate ? ` · ${b.avg_rate} µm/h` : ''}</span>
              {b.last && <span className="block truncate text-xs text-slate-500">{b.last.chocolate}{b.last.weight ? ` ${Number(b.last.weight).toFixed(2)} ct` : ''}{b.last.reason ? ` · ${b.last.reason}` : ''}</span>}</span>
            {(() => { const fb = floor?.batches?.find((x) => x.batch_no === b.batch_no); const st = historyStatus(b, fb ? batchWhere(fb).text : null);
              return <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${st.c}`}>{st.t}</span>; })()}</Link></li>))}</ul>)}
    </section>
  );
}
