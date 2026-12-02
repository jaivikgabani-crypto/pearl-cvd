'use client';
import Link from 'next/link';
import { useState } from 'react';
import PhotoView from '@/components/PhotoView';
import { fmtHours, hoursSince, type Machine } from '@/lib/floor';
import { usePlotUrls } from '@/lib/plots';

/** Growing batches: one simple line per machine — running first, then batches waiting between cycles. From the board data (works offline). */
export default function GrowingBatches({ machines, now }: { machines: Machine[]; now: number }) {
  const [q, setQ] = useState('');
  const t = q.trim().toLowerCase();
  const all = machines.filter((m) => m.batch);
  const sorted = all.filter((m) => !t || [m.code, m.batch!.batch_no, m.cycle?.run_no].some((x) => (x ?? '').toLowerCase().includes(t)))
    .sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
  const plots = usePlotUrls(all.map((m) => (m.state === 'operational' ? m.cycle?.id : null)));
  const running = sorted.filter((m) => m.state === 'operational' && m.cycle); const waiting = sorted.filter((m) => !(m.state === 'operational' && m.cycle));
  const row = (m: Machine) => {
    const run = m.state === 'operational' && m.cycle; const read = hoursSince(m.last_reading?.taken_at, now); const late = run && (read == null || read > 4);
    return (
      <li key={m.id}><Link href={`/machine?code=${m.code}`} className="flex min-h-14 items-center gap-3 px-3 py-2">
        <span className="w-14 shrink-0 text-lg font-bold">{m.code}</span>
        <span className="min-w-0 flex-1"><span className="block font-medium">{run ? `Cycle ${m.cycle!.cycle_no} · ${fmtHours(hoursSince(m.cycle!.start_at, now))}` : m.state === 'loaded' ? 'Loaded, not started' : `${m.batch!.cycles_done} cycle${m.batch!.cycles_done === 1 ? '' : 's'} done`}</span>
          <span className="block truncate text-xs text-slate-500">{m.batch!.batch_no ?? 'new batch'}{m.cycle?.run_no && run ? ` · ${m.cycle.run_no}` : ''}</span></span>
        {run && <span className={`shrink-0 text-xs ${late ? 'font-semibold text-red-700' : 'text-slate-500'}`}>{read == null ? 'no reading' : `read ${fmtHours(read)} ago`}</span>}
        {run && <PhotoView src={plots[m.cycle!.id]} alt={`Plotting photo ${m.code}`} />}
      </Link></li>);
  };
  return (
    <div className="space-y-3">
      <input className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search growing batches" />
      {!sorted.length && <p className="text-slate-500">{t ? `Nothing found for “${q}”.` : 'No batch on any machine.'}</p>}
      {running.length > 0 && <section><h2 className="mb-1 text-sm font-semibold text-slate-500">Growing now ({running.length})</h2>
        <ul className="divide-y divide-slate-100 rounded-2xl bg-white shadow-sm">{running.map(row)}</ul></section>}
      {waiting.length > 0 && <section><h2 className="mb-1 text-sm font-semibold text-slate-500">Between cycles ({waiting.length})</h2>
        <ul className="divide-y divide-slate-100 rounded-2xl bg-white text-slate-600 shadow-sm">{waiting.map(row)}</ul></section>}
    </div>
  );
}
