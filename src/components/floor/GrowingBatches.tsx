'use client';
import Link from 'next/link';
import { fmtHours, hhmm, hoursSince, type Machine } from '@/lib/floor';

const dt = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', hour: 'numeric', minute: '2-digit', hour12: true }) : '—');

/** Growing batches (like Kodllin's list): every machine with a batch on it — from the board data, so it works offline. */
export default function GrowingBatches({ machines, now }: { machines: Machine[]; now: number }) {
  const live = (m: Machine) => (m.state === 'operational' ? 0 : 1);   // running first, then batches between cycles
  const rows = machines.filter((m) => m.batch).sort((a, b) => live(a) - live(b) || a.code.localeCompare(b.code, 'en', { numeric: true }));
  if (!rows.length) return <p className="text-slate-500">No batch on any machine.</p>;
  return (
    <div className="overflow-x-auto rounded-2xl bg-white shadow-sm">
      <table className="min-w-full text-sm">
        <thead className="bg-slate-100 text-left text-xs text-slate-600"><tr>
          <th className="px-2 py-2">M/c</th><th className="px-2">Batch</th><th className="px-2">Run no</th><th className="px-2">Cycle</th><th className="px-2">Started</th>
          <th className="px-2">Running hrs</th><th className="px-2">Pcs</th><th className="px-2">Last reading</th><th className="px-2"></th></tr></thead>
        <tbody className="divide-y divide-slate-100">{rows.map((m) => {
          const run = m.state === 'operational' && m.cycle;
          return (
            <tr key={m.id} className={run ? '' : 'text-slate-500'}>
              <td className="px-2 py-2"><Link href={`/machine?code=${m.code}`} className="font-bold text-slate-900 underline-offset-2 hover:underline">{m.code}</Link></td>
              <td className="whitespace-nowrap px-2">{m.batch!.batch_no ?? 'new (number on sync)'}</td>
              <td className="whitespace-nowrap px-2">{run ? m.cycle!.run_no ?? '—' : '—'}</td>
              <td className="whitespace-nowrap px-2">{run ? `C${m.cycle!.cycle_no}` : m.state === 'loaded' ? 'loaded' : `${m.batch!.cycles_done} done`}</td>
              <td className="whitespace-nowrap px-2">{run ? dt(m.cycle!.start_at) : '—'}</td>
              <td className="whitespace-nowrap px-2 tabular-nums">{run ? hhmm(hoursSince(m.cycle!.start_at, now)) : '—'}</td>
              <td className="px-2 tabular-nums">{m.batch!.cells?.length || m.batch!.total_pieces || "—"}</td>
              <td className="whitespace-nowrap px-2">{m.last_reading ? `${fmtHours(hoursSince(m.last_reading.taken_at, now))} ago` : '—'}</td>
              <td className="whitespace-nowrap px-2">{m.batch!.batch_no && <Link href={`/result?q=${encodeURIComponent(m.batch!.batch_no)}`} className="text-sky-700 underline">Result</Link>}</td>
            </tr>);
        })}</tbody>
      </table>
    </div>
  );
}
