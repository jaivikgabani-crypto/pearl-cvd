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
import { useSession } from '@/lib/session';
import { isPlainAdmin } from '@/lib/sop';

// only an Admin ever loads it
const LabStock = dynamic(() => import('@/components/desk/LabStock'), { ssr: false });

const greet = (h: number) => (h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening');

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
  return (
    <Page title={`${greet(new Date(now).getHours())}${person ? `, ${person.name.split(' ')[0]}` : ''}`}
      sub={`${new Date(now).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}${mine !== 'lab' ? ` · ${DESK_LABEL[mine]} desk` : ''}`}
      action={can('reports.view') && mine !== 'owner' ? <Link href="/dashboard" className="flex min-h-11 items-center gap-1.5 rounded-xl bg-white px-3 text-sm font-semibold text-slate-900 shadow-sm ring-1 ring-slate-900/5"><Glyph k="dashboard" className="h-4 w-4" />Dashboard</Link> : undefined}>
      {/* Phase 6 (owner 20-12-2026): admin and shift incharge also see the Receiver-PIN handovers waiting for others */}
      {!cockpit && <Incoming compact showOthers={shift} />}
      {views.length > 1 && <Tabs value={view} onChange={setView} items={views.map((v) => [v, v === mine ? `My desk` : DESK_LABEL[v]] as [Desk, string])} />}
      {cockpit && <><LabStock /><Incoming compact showOthers /></>}
      {view === 'laser' && <LaserDesk now={now} />}
      {view === 'polish' && <PolishDesk now={now} />}
      {view === 'admin' && <AdminDesk now={now} cockpit={cockpit} />}
      {view === 'owner' && <OwnerDesk now={now} />}
      {/* owner 22-12-2026: readings and the relay cards first, for the Shift Incharge too; the vault queue and alerts below */}
      {view === 'lab' && (shift || rank === 'owner') && <FinalApprovals />}
      {/* everyone on the lab desk (owner 27-12-2026): what "Later" left after a result is here, with its next steps */}
      {view === 'lab' && !cockpit && <BoxWaiting compact />}
      {view === 'lab' && <LabDesk now={now} />}
      {view === 'lab' && mine === 'lab' && person?.role === 'supervisor' && <ShiftDesk now={now} />}
      {/* who signed what this shift: Today (LabDesk) has it below the relay cards; the Owner and Admin desks get it here */}
      {(person?.role === 'admin' || mine === 'owner') && (view === 'owner' || view === 'admin') && <ShiftActivity now={now} />}
    </Page>
  );
}
