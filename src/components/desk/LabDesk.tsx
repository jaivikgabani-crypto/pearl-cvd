'use client';
// Lab desk (owner 08-12-2026): inside the lab — readings round, cleaning, start, free machines, laser, utilities.
// Also part of the admin desk (owner 09-12-2026: "admin also can issue, take readings and do all tasks").
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { BatchName, Empty, List, Loading, Row, Section } from '@/components/ui';
import { bareRun, batchTag } from '@/lib/batchName';
import { isOwner } from '@/lib/desk';
import { fmtHours, hoursSince, type Machine, machineStatus, nextCycleNo, readingAge, sameName, useFloor } from '@/lib/floor';
import { agoShort, machinePrep, postOf, type Signed, STALL_MIN } from '@/lib/prepFlow';
import { supabase } from '@/lib/supabase';
import ShiftActivity from './ShiftActivity';
import { useLaser } from '@/lib/laser';
import { useSession } from '@/lib/session';
import { sopDuplicate } from '@/lib/sop';
import { isDue, useUtility } from '@/lib/utility';

const READING_OVERDUE_H = 4;
/** Machines needing the same action, as small chips — the whole list fits on one screen; tap = straight to the action. */
function Chips({ items }: { items: { code: string; href: string; note?: string; tone: string }[] }) {
  return (
    <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
      {items.map((x) => <Link key={x.code} href={x.href} aria-label={`${x.code}${x.note ? ` ${x.note}` : ''}`}
        className={`flex min-h-14 flex-col justify-center rounded-xl px-2 py-1.5 text-center ring-1 active:scale-[0.97] ${x.tone}`}>
        <span className="font-bold leading-tight">{x.code}</span>{x.note && <span className="truncate text-[11px] text-slate-600">{x.note}</span>}</Link>)}
    </div>);
}
type Relay = { m: Machine; href: string; label: string; done: number; next: string; last: Signed | null; idleMin: number; stalled: boolean; tone: 'post' | 'clean' | 'prep' };
/** Live Relay card (owner 22-12-2026): the machine + batch, how far, the next task in bold, where it was left off and by whom, one tap to
 *  pick it up. Amber once nobody has signed for 30 min. Everything is on the card (no tooltip): an operator arriving 10 min later reads it. */
function RelayCard({ r, me, owner, now }: { r: Relay; me: string | null; owner: boolean; now: number }) {
  const { floor } = useFloor();
  // prep can be signed before the batch is on the machine: its rows name the batch
  const pid = [...(r.m.prep?.stages ?? []), ...(r.m.prep?.leak_tests ?? [])].find((x) => x.batch_id)?.batch_id;
  const b = r.m.batch ?? (r.tone === 'prep' && pid ? floor?.batches?.find((x) => x.id === pid) : null) ?? null;
  const run = bareRun(batchTag(b, r.m.code)?.run); const c = r.m.cycle?.cycle_no ?? (b ? nextCycleNo(b) : null); const begun = !!r.last || (r.tone !== 'prep' && r.done > 0);
  const who = r.last?.by ? (sameName(r.last.by, me) ? 'You' : r.last.by) : null;
  return <Link href={owner ? `/machine?code=${r.m.code}` : r.href} aria-label={`${r.m.code}: ${r.label}, next ${r.next}${r.last ? `, left off ${r.last.what ?? ''} ${who ?? ''} ${agoShort(r.last.at, now)}` : ''}`}
    className={`press block rounded-2xl p-3 shadow-sm ring-1 ${r.stalled ? 'bg-amber-50 ring-amber-300' : 'bg-white ring-slate-900/5'}`}>
    <span className="flex min-w-0 items-center gap-2">
      <span className="flex min-w-0 flex-1 items-baseline gap-1.5 text-base"><b className="shrink-0">{r.m.code}</b>
        {run && <><span aria-hidden className="text-slate-400">·</span><BatchName run={run} asTitle /></>}{c ? <span className="shrink-0 text-sm font-semibold text-slate-600">· C{c}</span> : null}</span>
      <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${r.tone === 'post' ? 'bg-sky-500/10 text-sky-900' : r.tone === 'clean' ? 'bg-slate-500/10 text-slate-800' : 'bg-emerald-500/15 text-emerald-800'}`}>{r.label}</span></span>
    <span className="mt-1 block text-[15px] font-semibold text-slate-900">Next: {r.next}</span>
    <span className="mt-1 flex items-end gap-2">
      <span className={`min-w-0 flex-1 text-sm ${r.stalled ? 'text-amber-900' : 'text-slate-600'}`}>{r.last ? <>Left off: {r.last.what ? `${r.last.what} · ` : ''}{who ? `${who} · ` : ''}<span className="whitespace-nowrap">{agoShort(r.last.at, now)}</span></> : begun ? `${r.done} step${r.done > 1 ? 's' : ''} signed` : 'Not started yet'}
        {r.stalled && !r.last && <b className="block">Idle {r.idleMin < 60 ? `${Math.round(r.idleMin)} min` : `${Math.floor(r.idleMin / 60)} h ${Math.round(r.idleMin % 60)} min`}</b>}</span>
      <span className="flex min-h-11 shrink-0 items-center rounded-xl bg-slate-900 px-3 text-sm font-semibold text-white">{owner ? 'View →' : begun ? 'Pick up →' : 'Start →'}</span></span>
  </Link>;
}

/** the last cleaning step signed on each machine being cleaned (the snapshot keeps only step numbers): one read for all of them */
function useCleanLast(ms: Machine[], steps: { step_no: number; title: string }[] | undefined) {
  const { boot } = useSession(); const runs = ms.filter((m) => m.state === 'cleaning' && m.checklist_run_id);
  const key = runs.map((m) => `${m.checklist_run_id}:${m.checklist_done.length}`).sort().join(',');
  const [got, setGot] = useState<{ key: string; v: Record<string, Signed> }>({ key: '', v: {} });
  useEffect(() => {
    if (!key) return; let stop = false; const ids = key.split(',').map((x) => x.split(':')[0]);
    void supabase().from('checklist_run_steps').select('run_id, step_no, done_by, done_at').in('run_id', ids).is('deleted_at', null).order('done_at', { ascending: false }).limit(300)
      .then(({ data }) => { if (stop || !data) return; const v: Record<string, Signed> = {};
        for (const r of data as { run_id: string; step_no: number; done_by: string | null; done_at: string }[]) {
          const t = steps?.find((x) => x.step_no === r.step_no)?.title; if (v[r.run_id] || (t && sopDuplicate(t))) continue;
          v[r.run_id] = { by: boot?.people.find((p) => p.id === r.done_by)?.name ?? null, at: r.done_at, what: t ?? 'Cleaning step' }; }
        setGot({ key, v }); });
    return () => { stop = true; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- the step titles and names only label the result
  return got.key === key ? got.v : {};
}

/** Lab (inside the lab: operators, supervisors): readings round, cleaning, start, free machines, laser, utilities */
export default function LabDesk({ now }: { now: number }) {
  const { can, person, boot } = useSession(); const { floor } = useFloor(); const { laser } = useLaser(); const util = useUtility();
  const owner = isOwner(person, boot); const lead = owner || person?.role === 'supervisor' || person?.role === 'admin';
  const op = person?.role === 'operator';   // CVD operator: reactors only, no laser/polish (owner 20-12-2026)
  const ms = floor?.machines ?? [];
  const running = ms.filter((m) => machineStatus(m) === 'running');   // a shut-down machine takes no readings (audit P1-6)
  const due = running.filter((m) => { const { h } = readingAge(m, now); return h == null || h > READING_OVERDUE_H; })
    .sort((a, b) => (readingAge(b, now).h ?? 1e9) - (readingAge(a, now).h ?? 1e9));
  const post = ms.filter((m) => m.state === 'operational' && m.cycle?.shutdown_at);   // post-cycle checklist: leak, photo, carbon, result
  const toClean = ms.filter((m) => m.state === 'prep_needed');   // nobody has started: a chip at the bottom
  const steps = floor?.checklist_steps; const cleanLast = useCleanLast(ms, steps);
  // half-done work (owner 22-12-2026): post-cycle, cleaning begun, prep / start — full cards, stalled first, then the longest quiet
  const relay: Relay[] = [
    ...(can('floor.end_cycle') ? post.map((m): Relay => { const p = postOf(m.cycle!); const from = p.last ? Date.parse(p.last.at) : now; const idle = (now - from) / 60_000;
      return { m, href: `/machine?code=${m.code}&do=end`, label: p.label, done: p.done, next: p.next, last: p.last, idleMin: idle, stalled: idle > STALL_MIN, tone: 'post' }; }) : []),
    ...ms.flatMap((m): Relay[] => {
      if (m.state === 'cleaning' && can('floor.checklist')) { const p = machinePrep(m, steps, now)!; const last = (m.checklist_run_id && cleanLast[m.checklist_run_id]) || null;
        const idle = (now - Math.max(last ? Date.parse(last.at) : 0, Date.parse(m.since))) / 60_000;
        return [{ m, href: `/machine?code=${m.code}&do=checklist`, label: p.label, done: p.done, next: p.next, last, idleMin: idle, stalled: idle > STALL_MIN, tone: 'clean' }]; }
      if ((m.state === 'loaded' || m.state === 'available') && can('floor.start_cycle')) { const p = machinePrep(m, steps, now);
        return p ? [{ m, href: `/machine?code=${m.code}&do=start`, label: p.label, done: p.done, next: p.next, last: p.last, idleMin: p.idleMin, stalled: p.stalled, tone: 'prep' }] : []; }
      return []; }),
  ].sort((a, b) => Number(b.stalled) - Number(a.stalled) || b.idleMin - a.idleMin);
  const inRelay = new Set(relay.map((r) => r.m.id));
  const toLoad = ms.filter((m) => m.state === 'available' && !m.batch && !inRelay.has(m.id));
  const waiting = (floor?.batches ?? []).filter((b) => !b.final);   // batches waiting for a machine (owner 03-12-2026)
  const down = ms.filter((m) => m.state === 'down');
  const atLaser = laser?.pending ?? []; const lateLaser = atLaser.filter((j) => (hoursSince(j.issued_at, now) ?? 0) > (laser?.alert_hours ?? 24));
  const utilDue = (util?.forms ?? []).flatMap((f) => (f.unit_label ? f.units.map((u) => ({ f, u: u.id })) : [{ f, u: null as string | null }]))
    .filter(({ f, u }) => isDue(f, f.last.find((l) => l.unit_id === u), now));
  const byCode = (a: { code: string }, b: { code: string }) => a.code.localeCompare(b.code, 'en', { numeric: true });
  const nothing = !due.length && !relay.length && !toClean.length && !down.length && (op || !lateLaser.length) && !utilDue.length;
  return (
    <>
      {!floor && <Loading text="Loading…" hint="First time needs internet" />}
      {floor && nothing && <Empty>All caught up. Nothing waiting right now.</Empty>}

      {can('floor.reading') && running.length > 0 && (
        <Section title="Readings">
          <List><Row href={due[0] ? `/machine?code=${due[0].code}&do=reading` : `/machine?code=${running[0].code}&do=reading`} tone={due.length ? 'red' : 'green'}
            title="Readings round" sub={due.length ? `${due.length} of ${running.length} due · starts at ${due[0].code}` : `All ${running.length} running machines are up to date`} /></List>
        </Section>)}

      {relay.length > 0 && <Section title={`Pick up · ${relay.length} half-done`} action={relay.some((r) => r.stalled) ? <span className="text-xs font-semibold text-amber-800">{relay.filter((r) => r.stalled).length} idle &gt; {STALL_MIN} min</span> : undefined}>
        <div className="space-y-2">{relay.map((r) => <RelayCard key={r.m.id} r={r} me={person?.name ?? null} owner={owner} now={now} />)}</div></Section>}

      {/* who signed what this shift (owner 22-12-2026): full for Shift Incharge / Admin / Owner, one folded line for operators */}
      <ShiftActivity now={now} compact={!lead} />

      {down.length > 0 && <Section title={`In maintenance (${down.length})`} action={<Link href="/maintenance" className="text-sm font-semibold text-sky-700">Maintenance →</Link>}><List>{down.sort(byCode).map((m) => <Row key={m.id} href={`/machine?code=${m.code}`} tone="red" title={m.code} sub={m.down_reason ?? 'Down'} right={fmtHours(hoursSince(m.since, now))} />)}</List></Section>}

      {can('floor.checklist') && toClean.length > 0 && <Section title={`To clean (${toClean.length})`}>
        <Chips items={toClean.sort(byCode).map((m) => ({ code: m.code, href: `/machine?code=${m.code}&do=checklist`, note: 'to clean', tone: 'bg-amber-50 ring-amber-200' }))} /></Section>}

      {can('floor.start_cycle') && toLoad.length > 0 && <Section title={`Free machines (${toLoad.length})`}>
        {waiting.length > 0 && <div className="mb-2"><List><Row href="/batches" tone="violet" title={`${waiting.length} batch${waiting.length === 1 ? '' : 'es'} waiting for a machine`} sub="Tap a free machine to start one" /></List></div>}
        <Chips items={toLoad.sort(byCode).map((m) => ({ code: m.code, href: waiting.length ? `/machine?code=${m.code}&do=start` : `/machine?code=${m.code}`, note: waiting.length ? 'start' : 'free', tone: 'bg-white ring-slate-200' }))} /></Section>}

      {!op && can('laser.view') && atLaser.length > 0 && <Section title="Laser"><List>
        <Row href="/laser" tone={lateLaser.length ? 'red' : 'blue'} title={`${atLaser.length} job${atLaser.length === 1 ? '' : 's'} at the laser`} sub={lateLaser.length ? `${lateLaser.length} waiting more than ${laser?.alert_hours ?? 24} h` : 'Receive when they come back'} />
      </List></Section>}

      {can('utility.entry') && utilDue.length > 0 && <Section title="Utilities"><List>
        <Row href="/utilities" tone="amber" title={`${utilDue.length} utility reading${utilDue.length === 1 ? '' : 's'} due`} sub={[...new Set(utilDue.map((x) => x.f.name))].join(', ')} />
      </List></Section>}
    </>
  );
}
