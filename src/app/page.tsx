'use client';
// Today (owner 02-12-2026 redesign): the home screen says what needs doing now, for this person's rights — each item is one tap to the action.
// Working screen per person (owner 08-12-2026): laser desk, polish desk, lab (below), admin desk, owner desk. Admin and owner can look at any desk.
import dynamic from 'next/dynamic';
import Link from 'next/link';
import ShiftActivity from '@/components/desk/ShiftActivity';
import { useEffect, useState } from 'react';
import { useKept } from '@/lib/keep';
import AdminDesk, { ShiftDesk } from '@/components/desk/AdminDesk';
import BoxWaiting from '@/components/boxes/BoxWaiting';
import FinalApprovals from '@/components/FinalApproval';
import Incoming from '@/components/Incoming';
import LabDesk from '@/components/desk/LabDesk';
import LaserDesk from '@/components/desk/LaserDesk';
import OwnerDesk from '@/components/desk/OwnerDesk';
import PolishDesk from '@/components/desk/PolishDesk';
import { Glyph } from '@/components/Icon';
import { Page, Tabs } from '@/components/ui';
import { DESK_LABEL, deskOf, type Desk, isOwner } from '@/lib/desk';
import { useHandovers } from '@/lib/handover';
import { useSession } from '@/lib/session';
import { isPlainAdmin } from '@/lib/sop';

// only an Admin ever loads it
const LabStock = dynamic(() => import('@/components/desk/LabStock'), { ssr: false });

const greet = (h: number) => (h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening');
const TZ = 'Asia/Kolkata';   // the factory's clock, whatever the phone is set to
const hourIST = (ms: number) => Number(new Date(ms).toLocaleString('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }));

type Part = 'approve' | 'box' | 'plant' | 'machines' | 'shift' | 'receive' | 'active' | 'summary' | 'alerts' | 'actions';
/** three tabs a desk (01-01-2027): what waits on you is the first one. The Lab Office's own day stays one page */
const partsOf = (view: Desk, supervisor: boolean): [Part, string][] | null =>
  view === 'admin' ? [['approve', 'Approve'], ['box', 'Box'], ['plant', 'Plant']]
  : view === 'owner' ? [['alerts', 'Alerts'], ['actions', 'Actions'], ['plant', 'Plant']]
  : view === 'laser' || view === 'polish' ? [['receive', 'Receive'], ['active', 'Active'], ['summary', 'Summary']]
  : supervisor ? [['approve', 'Approvals'], ['machines', 'Machines'], ['shift', 'Shift']] : null;

export default function Today() {
  const { person, boot, can } = useSession();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  const mine = deskOf(person, boot);
  // admin and owner can look at the other desks (what each person sees); by role, not desk (21-12-2026): an admin on a shared
  // Lab device opens the Lab desk but can still switch to Admin
  const rank: Desk = person?.role === 'admin' ? (isOwner(person, boot) ? 'owner' : 'admin') : mine;
  const shift = rank === 'admin' || person?.role === 'supervisor';
  const all: Desk[] = rank === 'owner' ? ['owner', 'lab', 'laser', 'polish', 'admin'] : rank === 'admin' ? ['admin', 'lab', 'laser', 'polish'] : [mine];
  const views: Desk[] = all.includes(mine) ? all : [mine, ...all];
  // kept for Back (21-12-2026); a desk this person can't see falls back to their own
  const [kv, setView] = useKept<Desk>('home.desk', mine);
  const view: Desk = views.includes(kv) ? kv : mine;
  // Lab Stock Today (owner 30-12-2026): the Admin's, never the Owner's or the floor's; on their own desk and the Admin desk
  const cockpit = isPlainAdmin(person, boot) && (view === 'admin' || view === mine);
  const parts = partsOf(view, view === 'lab' && person?.role === 'supervisor');
  const [kp, setPart] = useKept<Part | ''>(`home.part.${view}`, '');
  const part = parts ? (parts.find(([k]) => k === kp)?.[0] ?? parts[0][0]) : null;
  const { mine: toSign } = useHandovers();   // said on the first tab, so a new lot is seen from any tab
  return (
    <Page title={`${greet(hourIST(now))}${person ? `, ${person.name.split(' ')[0]}` : ''}`}
      sub={<span className="flex flex-wrap items-center gap-x-2">
        <span>{new Date(now).toLocaleDateString('en-IN', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' })}{views.length < 2 && mine !== 'lab' ? ` · ${DESK_LABEL[mine]} desk` : ''}</span>
        {/* the desk switch is a small pill beside the date, so Home has one tab bar only (owner 02-01-2027) */}
        {views.length > 1 && <span className="relative inline-flex items-center">
          <select aria-label="Desk" value={view} onChange={(e) => setView(e.target.value as Desk)} className="h-9 appearance-none rounded-full bg-slate-500/10 pl-3 pr-7 font-semibold text-slate-900 ring-1 ring-inset ring-slate-500/20">
            {views.map((v) => <option key={v} value={v}>{DESK_LABEL[v]} desk</option>)}</select>
          <span aria-hidden className="pointer-events-none absolute right-2.5 text-xs text-slate-600">▾</span></span>}
      </span>}
      action={can('reports.view') && mine !== 'owner' ? <Link href="/dashboard" className="flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl bg-white px-3 text-sm font-semibold text-slate-900 shadow-sm ring-1 ring-slate-900/5"><Glyph k="dashboard" className="h-4 w-4" /><span className="max-sm:sr-only">Dashboard</span></Link> : undefined}>
      {parts && part && <Tabs value={part} onChange={setPart} items={parts.map(([k, l], n) => [k, n === 0 && k !== 'alerts' && toSign.length ? `${l} (${toSign.length})` : l] as [Part, string])} />}
      {!parts && <>
        {/* the Lab Office's day: receipts, then stock, then the queue (Phase 6, owner 20-12-2026) */}
        {!cockpit && <Incoming compact showOthers={shift} />}
        {cockpit && <><LabStock /><Incoming compact showOthers /></>}
        {(shift || rank === 'owner') && <FinalApprovals />}
        {!cockpit && <BoxWaiting compact />}
        <LabDesk now={now} />
      </>}
      {(view === 'laser' || view === 'polish') && <>
        {part === 'receive' && <Incoming compact showOthers={shift} />}
        {view === 'laser' && part !== 'receive' && <LaserDesk now={now} part={part as 'active' | 'summary'} />}
        {view === 'polish' && part !== 'receive' && <PolishDesk now={now} part={part as 'active' | 'summary'} />}
      </>}
      {view === 'admin' && <>
        {part === 'approve' && <><Incoming compact showOthers /><FinalApprovals /><AdminDesk now={now} part="approve" /></>}
        {part === 'box' && (cockpit ? <LabStock /> : <BoxWaiting compact />)}
        {part === 'plant' && <><AdminDesk now={now} part="plant" /><ShiftActivity now={now} /></>}
      </>}
      {view === 'owner' && <>
        {part === 'actions' && <><Incoming compact showOthers /><FinalApprovals /></>}
        <OwnerDesk now={now} part={part as 'alerts' | 'actions' | 'plant'} />
        {part === 'plant' && <ShiftActivity now={now} />}
      </>}
      {view === 'lab' && parts && <>
        {part === 'approve' && <><Incoming compact showOthers /><FinalApprovals /></>}
        {part === 'machines' && <LabDesk now={now} />}
        {part === 'shift' && <><BoxWaiting compact /><ShiftDesk now={now} /></>}
      </>}
    </Page>
  );
}
