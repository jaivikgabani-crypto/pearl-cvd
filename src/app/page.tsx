'use client';
// Today (owner 02-12-2026 redesign): the home screen says what needs doing now, for this person's rights — each item is one tap to the action.
// Working screen per person (owner 08-12-2026): laser desk, polish desk, lab (below), admin desk, owner desk. Admin and owner can look at any desk.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import AdminDesk from '@/components/desk/AdminDesk';
import LaserDesk from '@/components/desk/LaserDesk';
import OwnerDesk from '@/components/desk/OwnerDesk';
import PolishDesk from '@/components/desk/PolishDesk';
import { Empty, List, Page, Row, Section, Tabs } from '@/components/ui';
import { DESK_LABEL, deskOf, type Desk } from '@/lib/desk';
import { fmtHours, hoursSince, useFloor } from '@/lib/floor';
import { useLaser } from '@/lib/laser';
import { useSession } from '@/lib/session';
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
const greet = (h: number) => (h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening');

export default function Today() {
  const { person, boot, can } = useSession();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  const mine = deskOf(person, boot);
  const [view, setView] = useState<Desk>(mine);
  useEffect(() => { setView(mine); }, [mine]);
  // admin and owner can look at the other desks (what each person sees)
  const views: Desk[] = mine === 'owner' ? ['owner', 'lab', 'laser', 'polish', 'admin'] : mine === 'admin' ? ['admin', 'lab', 'laser', 'polish'] : [mine];
  return (
    <Page title={`${greet(new Date(now).getHours())}${person ? `, ${person.name.split(' ')[0]}` : ''}`}
      sub={`${new Date(now).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}${mine !== 'lab' ? ` · ${DESK_LABEL[mine]} desk` : ''}`}
      action={can('reports.view') && mine !== 'owner' ? <Link href="/dashboard" className="rounded-xl bg-white px-3 py-2 text-sm font-semibold text-sky-700 shadow-sm ring-1 ring-slate-900/5">Dashboard</Link> : undefined}>
      {views.length > 1 && <Tabs value={view} onChange={setView} items={views.map((v) => [v, v === mine ? `My desk` : DESK_LABEL[v]] as [Desk, string])} />}
      {view === 'laser' && <LaserDesk now={now} />}
      {view === 'polish' && <PolishDesk now={now} />}
      {view === 'admin' && <AdminDesk now={now} />}
      {view === 'owner' && <OwnerDesk now={now} />}
      {view === 'lab' && <LabDesk now={now} />}
    </Page>
  );
}

/** Lab (inside the lab: operators, supervisors): readings round, cleaning, start, free machines, laser, utilities */
function LabDesk({ now }: { now: number }) {
  const { can } = useSession(); const { floor } = useFloor(); const { laser } = useLaser(); const util = useUtility();
  const ms = floor?.machines ?? [];
  const running = ms.filter((m) => m.state === 'operational');
  const due = running.filter((m) => { const h = hoursSince(m.last_reading?.taken_at, now); return h == null || h > READING_OVERDUE_H; })
    .sort((a, b) => (hoursSince(b.last_reading?.taken_at, now) ?? 1e9) - (hoursSince(a.last_reading?.taken_at, now) ?? 1e9));
  const clean = ms.filter((m) => m.state === 'prep_needed' || m.state === 'cleaning');
  const toStart = ms.filter((m) => m.state === 'loaded' || (m.state === 'available' && m.batch));
  const toLoad = ms.filter((m) => m.state === 'available' && !m.batch);
  const waiting = floor?.batches ?? [];   // batches waiting for a machine (owner 03-12-2026)
  const down = ms.filter((m) => m.state === 'down');
  const atLaser = laser?.pending ?? []; const lateLaser = atLaser.filter((j) => (hoursSince(j.issued_at, now) ?? 0) > (laser?.alert_hours ?? 24));
  const utilDue = (util?.forms ?? []).flatMap((f) => (f.unit_label ? f.units.map((u) => ({ f, u: u.id })) : [{ f, u: null as string | null }]))
    .filter(({ f, u }) => isDue(f, f.last.find((l) => l.unit_id === u), now));
  const byCode = (a: { code: string }, b: { code: string }) => a.code.localeCompare(b.code, 'en', { numeric: true });
  const nothing = !due.length && !clean.length && !toStart.length && !down.length && !lateLaser.length && !utilDue.length;
  return (
    <>
      {!floor && <p className="text-slate-500">Loading… (first time needs internet)</p>}
      {floor && nothing && <Empty>All caught up. Nothing waiting right now.</Empty>}

      {can('floor.reading') && running.length > 0 && (
        <Section title="Readings">
          <List><Row href={due[0] ? `/machine?code=${due[0].code}&do=reading` : `/machine?code=${running[0].code}&do=reading`} tone={due.length ? 'red' : 'green'}
            title="Readings round" sub={due.length ? `${due.length} of ${running.length} due · starts at ${due[0].code}` : `All ${running.length} running machines are up to date`} /></List>
        </Section>)}

      {down.length > 0 && <Section title={`Down (${down.length})`}><List>{down.sort(byCode).map((m) => <Row key={m.id} href={`/machine?code=${m.code}`} tone="red" title={m.code} sub={m.down_reason ?? 'Down'} right={fmtHours(hoursSince(m.since, now))} />)}</List></Section>}

      {can('floor.checklist') && clean.length > 0 && <Section title={`Cleaning to do (${clean.length})`}>
        <Chips items={clean.sort(byCode).map((m) => ({ code: m.code, href: `/machine?code=${m.code}&do=checklist`, note: m.state === 'cleaning' ? `${m.checklist_done.length}/8 done` : 'to clean', tone: 'bg-amber-50 ring-amber-200' }))} /></Section>}

      {can('floor.start_cycle') && toStart.length > 0 && <Section title={`Ready to start (${toStart.length})`}>
        <Chips items={toStart.sort(byCode).map((m) => ({ code: m.code, href: `/machine?code=${m.code}&do=start`, note: `cycle ${(m.batch?.cycles_done ?? 0) + 1}`, tone: 'bg-violet-50 ring-violet-200' }))} /></Section>}

      {can('floor.start_cycle') && toLoad.length > 0 && <Section title={`Free machines (${toLoad.length})`}>
        {waiting.length > 0 && <div className="mb-2"><List><Row href="/batches" tone="violet" title={`${waiting.length} batch${waiting.length === 1 ? '' : 'es'} waiting for a machine`} sub="Tap a free machine to start one" /></List></div>}
        <Chips items={toLoad.sort(byCode).map((m) => ({ code: m.code, href: waiting.length ? `/machine?code=${m.code}&do=start` : `/machine?code=${m.code}`, note: waiting.length ? 'start' : 'free', tone: 'bg-white ring-slate-200' }))} /></Section>}

      {can('laser.view') && atLaser.length > 0 && <Section title="Laser"><List>
        <Row href="/laser" tone={lateLaser.length ? 'red' : 'blue'} title={`${atLaser.length} job${atLaser.length === 1 ? '' : 's'} at the laser`} sub={lateLaser.length ? `${lateLaser.length} waiting more than ${laser?.alert_hours ?? 24} h` : 'Receive when they come back'} />
      </List></Section>}

      {can('utility.entry') && utilDue.length > 0 && <Section title="Utilities"><List>
        <Row href="/utilities" tone="amber" title={`${utilDue.length} utility reading${utilDue.length === 1 ? '' : 's'} due`} sub={[...new Set(utilDue.map((x) => x.f.name))].join(', ')} />
      </List></Section>}
    </>
  );
}
