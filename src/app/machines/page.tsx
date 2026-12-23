'use client';
// Machines: every reactor as one tile — the state you need at a glance, tap for the machine. Batches have their own area (/batches).
import { useEffect, useState } from 'react';
import { useKept } from '@/lib/keep';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import ActIcon from '@/components/ActIcon';
import MachineTile from '@/components/floor/MachineTile';
import { Loading, Page } from '@/components/ui';
import { fmtHours, hoursSince, type Machine, machineStatus, useFloor } from '@/lib/floor';
import { useSession } from '@/lib/session';
import { isOwner } from '@/lib/desk';
import { warmMachines } from '@/lib/warm';

// owner 20-12-2026: one clean board for every role, PE01–PE30 in order, same-height cards, optional status filter pills
type Filter = 'all' | 'running' | 'shut' | 'idle' | 'down';
/** full names for screen readers; the pill shows the short one (owner 20-12-2026: 'Idle / Ready' was clipped at 390 px) */
const FULL: Partial<Record<Filter, string>> = { idle: 'Idle / Ready' };
const FILTERS: [Filter, string][] = [['all', 'All'], ['running', 'Running'], ['shut', 'Shut down'], ['idle', 'Idle'], ['down', 'Down']];
/** the filter bucket: machineStatus() (src/lib/floor.ts), with 'available' (operational, no cycle) under Idle / Ready */
const statusOf = (m: Machine): Filter => { const s = machineStatus(m); return s === 'available' ? 'idle' : s; };

export default function MachinesPage() {
  const { floor, cached } = useFloor(); const { can, person, boot } = useSession();
  // owner 14-12-2026: the owner and admin open the machine's running view; the floor is asked: take the reading, or open the machine page
  const toReading = can('floor.reading') && !(person?.role === 'admin' || isOwner(person, boot));   // by role (21-12-2026): an admin on a shared Lab device too
  const [now, setNow] = useState(() => Date.now()); const router = useRouter(); const [pick, setPick] = useState<Machine | null>(null);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  // old links to the Growing batches view now go to Batches
  useEffect(() => { if (new URLSearchParams(location.search).get('view') === 'growing') router.replace('/batches'); }, [router]);
  useEffect(() => { const t = setTimeout(() => void warmMachines().catch(() => {}), 600); return () => clearTimeout(t); }, []);   // the board first, then every machine behind it
  const [filter, setFilter] = useKept<Filter>('machines.filter', 'all');
  if (!floor) return <Loading text="Loading machines…" hint="First time needs internet" />;
  const all = [...floor.machines].sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
  const shown = all.filter((m) => filter === 'all' || statusOf(m) === filter);
  const running = floor.machines.filter((m) => machineStatus(m) === 'running').length;   // shut-down machines are not growing (audit P1-6)
  const down = floor.machines.filter((m) => machineStatus(m) === 'down').length;
  return (
    <Page title="Machines" sub={`${running} running${down ? ` · ${down} down` : ''}${cached ? ' · saved copy (offline)' : ''}`} wide
      action={all.some((m) => m.cycle && m.batch) ? <Link href="/labels/start?code=all" className="press inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-slate-800 ring-1 ring-slate-900/10">🏷 Start labels</Link> : undefined}>
      <div className="flex flex-wrap gap-2 py-1" role="group" aria-label="Filter by status">
        {FILTERS.map(([k, l]) => { const n = k === 'all' ? all.length : all.filter((m) => statusOf(m) === k).length;
          return <button key={k} type="button" aria-pressed={filter === k} aria-label={`${FULL[k] ?? l} ${n}`} onClick={() => setFilter(k)}
            className={`h-9 shrink-0 rounded-full px-3 text-sm font-semibold ring-1 ${filter === k ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-300'}`}>{l} {n}</button>; })}
      </div>
      <div className="grid auto-rows-fr grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
        {shown.map((m) => <MachineTile key={m.id} m={m} now={now} steps={floor?.checklist_steps} href={`/machine?code=${m.code}`} onPick={machineStatus(m) === 'running' && toReading ? () => setPick(m) : undefined} />)}
      </div>
      {pick && <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-900/50 p-4 backdrop-blur-sm sm:items-center" onClick={() => setPick(null)}>
        <div role="dialog" aria-label={`${pick.code}: what to do`} className="glass-sheet w-full max-w-sm rounded-3xl p-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]" onClick={(e) => e.stopPropagation()}>
          <p className="text-2xl font-bold text-slate-900">{pick.code}</p>
          <p className="text-sm text-slate-600">Cycle {pick.cycle?.cycle_no ?? '—'} · last reading {pick.last_reading ? `${fmtHours(hoursSince(pick.last_reading.taken_at, now))} ago` : 'none'}</p>
          <Link href={`/machine?code=${pick.code}&do=reading`} onClick={() => setPick(null)} className="press mt-4 flex min-h-16 items-center gap-3 rounded-2xl bg-slate-900 px-4 py-3 text-left text-lg font-semibold text-white">
            <ActIcon k="reading" onDark /><span className="flex-1">Add reading<span className="block text-sm font-normal text-slate-300">Values pre-filled · photos inside</span></span><span aria-hidden>→</span></Link>
          <Link href={`/machine?code=${pick.code}`} onClick={() => setPick(null)} className="press mt-2 flex min-h-16 items-center gap-3 rounded-2xl bg-white px-4 py-3 text-left text-lg font-semibold text-slate-900 ring-1 ring-slate-900/10">
            <ActIcon k="floor" /><span className="flex-1">Machine page<span className="block text-sm font-normal text-slate-600">Past readings, defects, photos, end cycle …</span></span><span aria-hidden>→</span></Link>
          <button onClick={() => setPick(null)} className="press mt-2 h-12 w-full rounded-2xl font-semibold text-slate-700">Cancel</button>
        </div></div>}
    </Page>
  );
}
