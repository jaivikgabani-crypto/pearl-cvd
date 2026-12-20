'use client';
// Machines: every reactor as one tile — the state you need at a glance, tap for the machine. Batches have their own area (/batches).
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import ActIcon from '@/components/ActIcon';
import MachineTile from '@/components/floor/MachineTile';
import { Loading, Page, Section } from '@/components/ui';
import { useAlerts } from '@/components/desk/OwnerDesk';
import { baseline, HEAT_ORDER, heatOf, type Heat, useCycles } from '@/lib/command';
import { depositionHours, fmtHours, hoursSince, type Machine, useFloor } from '@/lib/floor';
import { useSession } from '@/lib/session';
import { deskOf, isOwner } from '@/lib/desk';

const HEAT: Record<Heat, [string, string]> = { red: ['bg-red-50 ring-red-300', 'Red'], amber: ['bg-amber-50 ring-amber-300', 'Amber'], idle: ['bg-slate-100 ring-slate-200', 'Idle'], green: ['bg-emerald-50 ring-emerald-300', 'Growing'] };
/** 30-reactor heat grid (owner 20-12-2026, Phase 6): uniform tiles Red → Amber → Idle → Green; read only for the owner */
function HeatGrid({ ms, now }: { ms: Machine[]; now: number }) {
  const alerts = useAlerts(now) ?? []; const rows = useCycles(30) ?? [];
  const tiles = ms.map((m) => ({ m, heat: heatOf(m, alerts), defect: alerts.some((a) => a.key === `${m.code}-def`) }))
    .sort((a, b) => HEAT_ORDER.indexOf(a.heat) - HEAT_ORDER.indexOf(b.heat) || a.m.code.localeCompare(b.m.code, 'en', { numeric: true }));
  return <div className="grid auto-rows-fr grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-6" aria-label="Heat grid">
    {tiles.map(({ m, heat, defect }) => { const run = m.state === 'operational'; const dep = run ? depositionHours(m.cycle, now) : null; const um = baseline(rows, m.id);
      return <Link key={m.id} href={`/machine?code=${m.code}`} aria-label={`${m.code} ${HEAT[heat][1]}`} className={`press flex h-24 flex-col justify-between rounded-xl p-2 ring-1 ${HEAT[heat][0]}`}>
        <span className="flex items-center justify-between gap-1"><b className="text-slate-900">{m.code}</b>{defect && <span className="rounded bg-red-600 px-1 text-[11px] font-semibold text-white">⚠</span>}</span>
        <span className="text-[11px] leading-tight text-slate-700">{run ? `${fmtHours(dep)} dep · ${m.batch?.total_pieces ?? '—'} pcs` : m.state === 'down' ? 'Down' : `Idle ${fmtHours(hoursSince(m.since, now))}`}
          <span className="block tabular-nums">{um != null ? `~${um.toFixed(1)} µm/h` : '— µm/h'}</span></span></Link>; })}
  </div>;
}

export default function MachinesPage() {
  const { floor, cached } = useFloor(); const { can, person, boot } = useSession();
  // owner 14-12-2026: the owner and admin open the machine's running view; the floor is asked: take the reading, or open the machine page
  const toReading = can('floor.reading') && !['owner', 'admin'].includes(deskOf(person, boot));
  const [now, setNow] = useState(() => Date.now()); const router = useRouter(); const [pick, setPick] = useState<Machine | null>(null);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  // old links to the Growing batches view now go to Batches
  useEffect(() => { if (new URLSearchParams(location.search).get('view') === 'growing') router.replace('/batches'); }, [router]);
  const owner = isOwner(person, boot);
  if (!floor) return <Loading text="Loading machines…" hint="First time needs internet" />;
  const groups = new Map<string, Machine[]>();
  for (const m of [...floor.machines].sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }))) groups.set(m.area ?? 'Machines', [...(groups.get(m.area ?? 'Machines') ?? []), m]);
  const running = floor.machines.filter((m) => m.state === 'operational').length;
  const down = floor.machines.filter((m) => m.state === 'down').length;
  return (
    <Page title="Machines" sub={`${running} running${down ? ` · ${down} down` : ''}${cached ? ' · saved copy (offline)' : ''}`} wide>
      {owner && <HeatGrid ms={floor.machines} now={now} />}
      {!owner && [...groups.entries()].map(([g, ms]) => (
        <Section key={g} title={g}>
          <div className="grid auto-rows-fr grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {ms.map((m) => <MachineTile key={m.id} m={m} now={now} href={`/machine?code=${m.code}`} onPick={m.state === 'operational' && !m.cycle?.shutdown_at && toReading ? () => setPick(m) : undefined} />)}
          </div>
        </Section>))}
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
