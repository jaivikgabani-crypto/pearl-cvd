'use client';
// Machines: every reactor as one tile — the state you need at a glance, tap for the machine. Batches have their own area (/batches).
import { useEffect, useState } from 'react';
import { useKept } from '@/lib/keep';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import ActIcon from '@/components/ActIcon';
import MachineTile, { READING_OVERDUE_H } from '@/components/floor/MachineTile';
import HandoverCard from '@/components/floor/HandoverCard';
import { Loading, Page } from '@/components/ui';
import { fmtHours, hoursSince, type Machine, machineStatus, readingAge, useFloor } from '@/lib/floor';
import { clock, countdown, handoverSummary } from '@/lib/shiftHandover';
import { useSession } from '@/lib/session';
import { isOwner } from '@/lib/desk';
import { mayRunFeed } from '@/lib/runFeed';
import { prepView } from '@/lib/prepView';
import { warmMachines } from '@/lib/warm';

// owner 20-12-2026: one clean board for every role, PE01–PE30 in order, same-height cards, optional status filter pills
type Filter = 'all' | 'running' | 'shut' | 'idle' | 'down';
/** full names for screen readers; the pill shows the short one (owner 20-12-2026: 'Idle / Ready' was clipped at 390 px) */
const FULL: Partial<Record<Filter, string>> = { idle: 'Idle / Ready' };
/** the shift handover on top of the board (owner 24-12-2026): each count is also a filter */
type Hand = 'unread' | 'plans' | 'seenBad' | 'due';
const FILTERS: [Filter, string][] = [['all', 'All'], ['running', 'Running'], ['shut', 'Shut down'], ['idle', 'Idle'], ['down', 'Down']];
/** the filter bucket: machineStatus() (src/lib/floor.ts), with 'available' (operational, no cycle) under Idle / Ready */
const statusOf = (m: Machine): Filter => { const s = machineStatus(m); return s === 'available' ? 'idle' : s; };

export default function MachinesPage() {
  const { floor, cached } = useFloor(); const { can, person, boot } = useSession();
  // owner 14-12-2026: the owner and admin open the machine's running view; the floor is asked: take the reading, or open the machine page
  const toReading = can('floor.reading') && !(person?.role === 'admin' || isOwner(person, boot));   // by role (21-12-2026): an admin on a shared Lab device too
  // prep and shut-down progress on the tiles: CVD operator and Shift Incharge only (owner 25-12-2026); every other board stays as it was
  const relay = (person?.role === 'operator' || person?.role === 'supervisor') && !isOwner(person, boot);
  const [now, setNow] = useState(() => Date.now()); const router = useRouter(); const [pick, setPick] = useState<Machine | null>(null);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  // old links to the Growing batches view now go to Batches
  useEffect(() => { if (new URLSearchParams(location.search).get('view') === 'growing') router.replace('/batches'); }, [router]);
  useEffect(() => { const t = setTimeout(() => void warmMachines().catch(() => {}), 600); return () => clearTimeout(t); }, []);   // the board first, then every machine behind it
  const [filter, setFilter] = useKept<Filter>('machines.filter', 'all');
  const [hand, setHand] = useState<Hand | null>(null);
  useEffect(() => { const h = new URLSearchParams(location.search).get('show'); if (h === 'unread' || h === 'plans' || h === 'seenBad' || h === 'due') setHand(h); }, []);   // the one-line link on Today
  if (!floor) return <Loading text="Loading machines…" hint="First time needs internet" />;
  const all = [...floor.machines].sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
  const sum = handoverSummary(all, now, person?.id); const due = all.filter((m) => machineStatus(m) === 'running').filter((m) => { const { h } = readingAge(m, now); return h == null || h > READING_OVERDUE_H; }).map((m) => m.code);
  const lists: Record<Hand, string[]> = { unread: sum.unread, plans: sum.plans, seenBad: sum.seenBad, due };
  const shown = all.filter((m) => (hand ? lists[hand].includes(m.code) : filter === 'all' || statusOf(m) === filter)); const picked = pick && (all.find((m) => m.id === pick.id) ?? pick);
  const running = floor.machines.filter((m) => machineStatus(m) === 'running').length;   // shut-down machines are not growing (audit P1-6)
  const down = floor.machines.filter((m) => machineStatus(m) === 'down').length;
  return (
    <Page title="Machines" sub={`${running} running${down ? ` · ${down} down` : ''}${cached ? ' · saved copy (offline)' : ''}`} wide>
      <section aria-label="Shift handover" className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-900/5">
        <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm"><span className="font-semibold text-slate-900">{sum.shift === 'day' ? 'Day' : 'Night'} shift handover</span>
          <span className="text-slate-600">{sum.next ? <>Next: <b className="text-slate-900">{sum.next.code}</b> shuts at {clock(sum.next.due)} · {countdown(sum.next.due, now).t}</> : 'No shut-down planned'}</span></p>
        <div className="mt-2 grid grid-cols-4 gap-1.5" role="group" aria-label="Filter by handover">
          {([['unread', 'To read', 'text-sky-800'], ['plans', 'Plans on', 'text-slate-900'], ['seenBad', 'Defects seen', 'text-amber-800'], ['due', 'Reading due', 'text-red-700']] as const).map(([k, l, c]) => { const n = lists[k].length;
            return <button key={k} type="button" aria-pressed={hand === k} disabled={!n && hand !== k} onClick={() => setHand(hand === k ? null : k)} className={`min-h-14 min-w-0 rounded-xl px-1 py-1.5 text-center ring-1 ring-inset ${hand === k ? 'bg-slate-900 text-white ring-slate-900' : 'bg-slate-50 ring-slate-200'}`}>
              <span className={`block text-lg font-semibold leading-tight tabular-nums ${hand === k ? '' : n ? c : 'text-slate-500'}`}>{n}</span><span className={`block text-[11px] font-medium leading-tight ${hand === k ? '' : 'text-slate-600'}`}>{l}</span></button>; })}</div>
      </section>
      <div className="flex flex-wrap gap-2 py-1" role="group" aria-label="Filter by status">
        {FILTERS.map(([k, l]) => { const n = k === 'all' ? all.length : all.filter((m) => statusOf(m) === k).length;
          return <button key={k} type="button" aria-pressed={!hand && filter === k} aria-label={`${FULL[k] ?? l} ${n}`} onClick={() => { setHand(null); setFilter(k); }}
            className={`h-9 shrink-0 rounded-full px-3 text-sm font-semibold ring-1 ${!hand && filter === k ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-300'}`}>{l} {n}</button>; })}
      </div>
      <div className="grid auto-rows-fr grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
        {shown.map((m) => <MachineTile key={m.id} m={m} now={now} me={person?.id} prep={relay ? prepView(m, floor) : null} href={`/machine?code=${m.code}`} onPick={machineStatus(m) === 'running' && toReading ? () => setPick(m) : undefined} />)}
      </div>
      {picked && <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-900/50 p-4 backdrop-blur-sm sm:items-center" onClick={() => setPick(null)}>
        <div role="dialog" aria-label={`${picked.code}: what to do`} className="glass-sheet max-h-[88vh] w-full max-w-sm overflow-y-auto rounded-3xl p-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]" onClick={(e) => e.stopPropagation()}>
          <p className="text-2xl font-bold text-slate-900">{picked.code}</p>
          <p className="text-sm text-slate-600">Cycle {picked.cycle?.cycle_no ?? '—'} · last reading {picked.last_reading ? `${fmtHours(hoursSince(picked.last_reading.taken_at, now))} ago` : 'none'}</p>
          <div className="mt-3"><HandoverCard m={picked} quiet /></div>
          <Link href={`/machine?code=${picked.code}&do=reading`} onClick={() => setPick(null)} className="press mt-4 flex min-h-16 items-center gap-3 rounded-2xl bg-slate-900 px-4 py-3 text-left text-lg font-semibold text-white">
            <ActIcon k="reading" onDark /><span className="flex-1">Add reading<span className="block text-sm font-normal text-slate-300">Values pre-filled · photos inside</span></span><span aria-hidden>→</span></Link>
          <Link href={`/machine?code=${picked.code}`} onClick={() => setPick(null)} className="press mt-2 flex min-h-16 items-center gap-3 rounded-2xl bg-white px-4 py-3 text-left text-lg font-semibold text-slate-900 ring-1 ring-slate-900/10">
            <ActIcon k="floor" /><span className="flex-1">Machine page<span className="block text-sm font-normal text-slate-600">Past readings, defects, photos, end cycle …</span></span><span aria-hidden>→</span></Link>
          {mayRunFeed(person?.role, isOwner(person, boot)) && <Link href={`/machine?code=${picked.code}&do=feed`} onClick={() => setPick(null)} className="press mt-2 flex min-h-16 items-center gap-3 rounded-2xl bg-white px-4 py-3 text-left text-lg font-semibold text-slate-900 ring-1 ring-slate-900/10">
            <ActIcon k="history" /><span className="flex-1">Run Feed<span className="block text-sm font-normal text-slate-600">This run and the ones before, with photos</span></span><span aria-hidden>→</span></Link>}
          <button onClick={() => setPick(null)} className="press mt-2 h-12 w-full rounded-2xl font-semibold text-slate-700">Cancel</button>
        </div></div>}
    </Page>
  );
}
