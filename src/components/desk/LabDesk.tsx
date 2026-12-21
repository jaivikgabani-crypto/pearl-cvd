'use client';
// Lab desk (owner 08-12-2026): inside the lab — readings round, cleaning, start, free machines, laser, utilities.
// Also part of the admin desk (owner 09-12-2026: "admin also can issue, take readings and do all tasks").
import Link from 'next/link';
import { Empty, List, Loading, Row, Section } from '@/components/ui';
import { fmtHours, hoursSince, machineStatus, nextCycleNo, readingAge, useFloor } from '@/lib/floor';
import { useLaser } from '@/lib/laser';
import { useSession } from '@/lib/session';
import { cleaningProgress } from '@/lib/sop';
import { machinePrep, relayText } from '@/lib/prepFlow';
import { isDue, useUtility } from '@/lib/utility';

const READING_OVERDUE_H = 4;
/** Machines needing the same action, as small chips — the whole list fits on one screen; tap = straight to the action. */
function Chips({ items }: { items: { code: string; href: string; note?: string; tone: string; /** read out instead of code + note */ label?: string }[] }) {
  return (
    <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
      {items.map((x) => <Link key={x.code} href={x.href} aria-label={`${x.code}${x.label ? ` · ${x.label}` : x.note ? ` ${x.note}` : ''}`} title={x.label}
        className={`flex min-h-14 flex-col justify-center rounded-xl px-2 py-1.5 text-center ring-1 active:scale-[0.97] ${x.tone}`}>
        <span className="font-bold leading-tight">{x.code}</span>{x.note && <span className="truncate text-[11px] text-slate-600">{x.note}</span>}</Link>)}
    </div>);
}
/** Lab (inside the lab: operators, supervisors): readings round, cleaning, start, free machines, laser, utilities */
export default function LabDesk({ now }: { now: number }) {
  const { can, person } = useSession(); const { floor } = useFloor(); const { laser } = useLaser(); const util = useUtility();
  const op = person?.role === 'operator';   // CVD operator: reactors only, no laser/polish (owner 20-12-2026)
  const ms = floor?.machines ?? [];
  const running = ms.filter((m) => machineStatus(m) === 'running');   // a shut-down machine takes no readings (audit P1-6)
  const due = running.filter((m) => { const { h } = readingAge(m, now); return h == null || h > READING_OVERDUE_H; })
    .sort((a, b) => (readingAge(b, now).h ?? 1e9) - (readingAge(a, now).h ?? 1e9));
  const post = ms.filter((m) => m.state === 'operational' && m.cycle?.shutdown_at);   // post-cycle checklist: leak, photo, carbon, result
  const clean = ms.filter((m) => m.state === 'prep_needed' || m.state === 'cleaning');
  const toStart = ms.filter((m) => m.state === 'loaded' || (m.state === 'available' && m.batch));
  const toLoad = ms.filter((m) => m.state === 'available' && !m.batch);
  const waiting = (floor?.batches ?? []).filter((b) => !b.final);   // batches waiting for a machine (owner 03-12-2026)
  const down = ms.filter((m) => m.state === 'down');
  const atLaser = laser?.pending ?? []; const lateLaser = atLaser.filter((j) => (hoursSince(j.issued_at, now) ?? 0) > (laser?.alert_hours ?? 24));
  const utilDue = (util?.forms ?? []).flatMap((f) => (f.unit_label ? f.units.map((u) => ({ f, u: u.id })) : [{ f, u: null as string | null }]))
    .filter(({ f, u }) => isDue(f, f.last.find((l) => l.unit_id === u), now));
  const byCode = (a: { code: string }, b: { code: string }) => a.code.localeCompare(b.code, 'en', { numeric: true });
  const nothing = !due.length && !post.length && !clean.length && !toStart.length && !down.length && (op || !lateLaser.length) && !utilDue.length;
  return (
    <>
      {!floor && <Loading text="Loading…" hint="First time needs internet" />}
      {floor && nothing && <Empty>All caught up. Nothing waiting right now.</Empty>}

      {can('floor.reading') && running.length > 0 && (
        <Section title="Readings">
          <List><Row href={due[0] ? `/machine?code=${due[0].code}&do=reading` : `/machine?code=${running[0].code}&do=reading`} tone={due.length ? 'red' : 'green'}
            title="Readings round" sub={due.length ? `${due.length} of ${running.length} due · starts at ${due[0].code}` : `All ${running.length} running machines are up to date`} /></List>
        </Section>)}

      {down.length > 0 && <Section title={`In maintenance (${down.length})`} action={<Link href="/maintenance" className="text-sm font-semibold text-sky-700">Maintenance →</Link>}><List>{down.sort(byCode).map((m) => <Row key={m.id} href={`/machine?code=${m.code}`} tone="red" title={m.code} sub={m.down_reason ?? 'Down'} right={fmtHours(hoursSince(m.since, now))} />)}</List></Section>}

      {can('floor.end_cycle') && post.length > 0 && <Section title={`Post-cycle checklist (${post.length})`}>
        <Chips items={post.sort(byCode).map((m) => ({ code: m.code, href: `/machine?code=${m.code}&do=end`, note: 'result', tone: 'bg-amber-50 ring-amber-200' }))} /></Section>}

      {can('floor.checklist') && clean.length > 0 && <Section title={`Cleaning to do (${clean.length})`}>
        <Chips items={clean.sort(byCode).map((m) => ({ code: m.code, href: `/machine?code=${m.code}&do=checklist`, note: m.state === 'cleaning' ? `${cleaningProgress(floor?.checklist_steps, m.checklist_done).done}/${cleaningProgress(floor?.checklist_steps, m.checklist_done).total} done` : 'to clean', tone: 'bg-amber-50 ring-amber-200' }))} /></Section>}

      {can('floor.start_cycle') && toStart.length > 0 && <Section title={`Ready to start (${toStart.length})`}>
        {/* the prep relay (owner 21-12-2026): where each one is, amber once nobody has signed for 30 min; the full line is the label */}
        <Chips items={toStart.sort(byCode).map((m) => { const p = machinePrep(m, floor?.checklist_steps, now);
          return { code: m.code, href: `/machine?code=${m.code}&do=start`, note: p ? (p.stalled ? `idle ${Math.round(p.idleMin)}m` : p.label) : `cycle ${nextCycleNo(m.batch)}`,
            label: p ? relayText(p, now) : undefined, tone: p?.stalled ? 'bg-amber-50 ring-amber-300' : 'bg-violet-50 ring-violet-200' }; })} /></Section>}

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
