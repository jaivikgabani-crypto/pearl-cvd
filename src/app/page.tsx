'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { fmtHours, hoursSince, type Machine, STATE_COLOR, STATE_LABEL, useFloor } from '@/lib/floor';
import GrowingBatches from '@/components/floor/GrowingBatches';
import { useSession } from '@/lib/session';

const READING_OVERDUE_H = 4;

export default function MachineBoard() {
  const { floor, cached } = useFloor(); const { can } = useSession();
  const [now, setNow] = useState(() => Date.now()); const [view, setView] = useState<'board' | 'growing'>('board');
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  if (!floor) return <p className="p-6 text-slate-500">Loading machines… (first time needs internet)</p>;

  const counts = floor.machines.reduce<Record<string, number>>((a, m) => ({ ...a, [m.state]: (a[m.state] ?? 0) + 1 }), {});
  const groups = new Map<string, Machine[]>();
  for (const m of [...floor.machines].sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }))) {
    const k = m.area ?? 'No area'; groups.set(k, [...(groups.get(k) ?? []), m]);
  }
  const running = floor.machines.filter((m) => m.state === 'operational');
  // readings round starts at the machine whose last reading is oldest
  const firstDue = [...running].sort((a, b) => (hoursSince(b.last_reading?.taken_at, now) ?? 1e9) - (hoursSince(a.last_reading?.taken_at, now) ?? 1e9))[0];
  const dueCount = running.filter((m) => { const h = hoursSince(m.last_reading?.taken_at, now); return h == null || h > READING_OVERDUE_H; }).length;
  return (
    <main className="p-3 sm:p-4">
      {can('floor.reading') && firstDue && (
        <Link href={`/machine?code=${firstDue.code}&do=reading`} className="mb-3 flex min-h-16 items-center justify-between rounded-2xl bg-slate-900 px-5 text-white shadow-sm active:opacity-80">
          <span><span className="block text-lg font-bold">Readings round</span><span className="text-sm text-slate-300">{running.length} running · {dueCount} due · starts at {firstDue.code}</span></span>
          <span className="text-2xl" aria-hidden>→</span>
        </Link>)}
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="mr-auto text-xl font-bold">Machines <span className="text-base font-normal text-slate-500">({floor.machines.length})</span></h1>
        <span className="text-xs text-slate-600">Running {counts.operational ?? 0} · Prep {counts.prep_needed ?? 0} · Down {counts.down ?? 0}</span>
        {cached && <span className="text-xs text-slate-500">Saved copy (offline)</span>}
      </div>
      <div className="mb-3 flex gap-2" role="tablist">
        {([['board', 'Board'], ['growing', `Growing batches (${floor.machines.filter((m) => m.batch && m.state === 'operational').length} running · ${floor.machines.filter((m) => m.batch && m.state !== 'operational').length} between cycles)`]] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={view === k} onClick={() => setView(k)} className={`h-11 rounded-xl px-4 font-semibold ${view === k ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white'}`}>{l}</button>))}
      </div>
      {view === 'growing' && <GrowingBatches machines={floor.machines} now={now} />}
      {view === 'board' && [...groups.entries()].map(([g, ms]) => (
        <section key={g} className="mb-5">
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{g}</h2>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-8">
            {ms.map((m) => {
              const running = m.state === 'operational' ? hoursSince(m.cycle?.start_at ?? m.since, now) : null;
              const readAge = hoursSince(m.last_reading?.taken_at, now);
              const overdue = m.state === 'operational' && (readAge == null || readAge > READING_OVERDUE_H);
              return (
                <Link key={m.id} href={m.state === 'operational' && can('floor.reading') ? `/machine?code=${m.code}&do=reading` : `/machine?code=${m.code}`} className={`relative rounded-2xl border p-2.5 shadow-sm active:opacity-80 ${STATE_COLOR[m.state]}`}>
                  {!!m.pending && <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-sky-500 ring-2 ring-white" title="Not synced yet" />}
                  <div className="text-lg font-bold leading-tight">{m.code}</div>
                  <div className="text-[11px] font-semibold uppercase leading-tight">{STATE_LABEL[m.state]}{m.state === 'cleaning' ? ` ${m.checklist_done.length}/8` : ''}</div>
                  {m.state === 'operational' && <div className="mt-1 text-xs leading-tight">{fmtHours(running)} · C{m.cycle?.cycle_no}</div>}
                  {m.batch && m.state !== 'operational' && <div className="mt-1 truncate text-[11px] leading-tight opacity-80">{m.batch.batch_no ?? 'new batch'}</div>}
                  {m.state === 'down' && <div className="mt-1 truncate text-[11px] leading-tight">{m.down_reason}</div>}
                  {overdue && <div className="mt-1 rounded bg-red-600 px-1 text-[10px] font-bold text-white">Reading {readAge == null ? 'missing' : `${Math.floor(readAge)} h`}</div>}
                </Link>
              );
            })}
          </div>
        </section>
      ))}
    </main>
  );
}
