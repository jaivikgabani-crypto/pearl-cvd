'use client';
// Admin desk (owner 08-12-2026): set-up and checks — people and rights, machines, devices, parties, forms;
// what needs the admin's attention (people without a PIN, machines down, entries that need review).
// Owner 09-12-2026: "admin also can issue, take readings and do all tasks in process" — so the admin desk also holds
// all the work: the lab (readings, cleaning, start), the laser and the polish, one tap to each action.
import BoxWaiting from '@/components/boxes/BoxWaiting';
import FinalApprovals from '@/components/FinalApproval';
import { isPlainAdmin } from '@/lib/sop';
import { staffOf } from '@/lib/staff';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { List, Row, Section } from '@/components/ui';
import { fmtHours, hoursSince, useFloor } from '@/lib/floor';
import { counts, subscribe } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { useAnswer } from '@/lib/answer';
import { AlertList, useAlerts } from './OwnerDesk';

/** one place per tile: its icon on top, then what it is (owner 24-12-2026: an icon on every tile) */
export function Tiles({ items }: { items: { href: string; ic: string; title: string; sub: string; show?: boolean }[] }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {items.filter((x) => x.show !== false).map((x) => (
        <Link key={x.href} href={x.href} className="surface press flex min-h-28 flex-col gap-2 rounded-2xl p-3">
          <Icon k={x.ic} /><span className="min-w-0"><span className="block font-semibold leading-tight">{x.title}</span><span className="mt-0.5 block text-xs text-slate-600">{x.sub}</span></span></Link>))}
    </div>);
}

type Zone = { zone: number; subs: { sub: string; pcs: number; ct: number }[] };
/** Admin / Shift Incharge (owner 20-12-2026, Phase 6): reactor alerts + the PE15 heat-treatment and Lab Office Vault queues (stock_zones) */
export function ShiftDesk({ now }: { now: number }) {
  const alerts = useAlerts(now); const { data, err } = useAnswer<{ zones?: Zone[] }>('stock_zones', () => supabase().rpc('stock_zones'));
  const z = data ? data.zones ?? [] : err ? [] : null;
  const sub = (zone: number, name: string) => z?.find((x) => x.zone === zone)?.subs.find((s) => s.sub === name);
  const q = [{ t: 'PE15 · post-cycle result & heat treatment', ic: 'utilities', s: sub(2, 'Post-cycle result & PE15') }, { t: 'Lab Office Vault · reserved for laser', ic: 'vault', s: sub(1, 'Reserved for Laser') }];
  return <>
    <Section title="PE15 / Lab Vault queue"><List>{q.map((x) => <Row key={x.t} href="/stock" lead={<Icon k={x.ic} tone={x.s?.pcs ? 'violet' : undefined} />} title={x.t}
      sub={!z ? 'Loading…' : x.s ? `${x.s.pcs} pcs · ${Number(x.s.ct).toFixed(2)} ct` : 'Empty'} />)}</List></Section>
    <Section title="Reactor alerts"><AlertList alerts={alerts} limit={8} /></Section>
  </>;
}

export default function AdminDesk({ now, cockpit }: { now: number; /** Lab Stock Today is above: its box list is not said twice */ cockpit?: boolean }) {
  const { person, boot, can } = useSession(); const { floor } = useFloor();
  const [c, setC] = useState({ pending: 0, conflict: 0 });
  useEffect(() => { const load = () => { void counts().then(setC); }; load(); return subscribe(load); }, []);
  const noPin = (boot?.people ?? []).filter((p) => !p.has_pin);
  const down = (floor?.machines ?? []).filter((m) => m.state === 'down');
  const owner = staffOf(boot).find((p) => p.owner);
  return (
    <>
      <FinalApprovals />
      {!cockpit && <BoxWaiting compact />}
      <Section title="Needs attention">
        <List>
          {c.conflict > 0 && <Row href="/sync" lead={<Icon k="sync" tone="red" />} title={`${c.conflict} entr${c.conflict === 1 ? 'y needs' : 'ies need'} review`} sub="The server refused them: fix or discard" />}
          {down.map((m) => <Row key={m.id} href={`/machine?code=${m.code}`} lead={<Icon k="maintenance" tone="red" />} title={`${m.code} in maintenance`} sub={[m.down_reason ?? 'Down', m.maintenance?.blocker].filter(Boolean).join(' · ')} right={fmtHours(hoursSince(m.since, now))} />)}
          {noPin.length > 0 && <Row href="/admin?tab=people" lead={<Icon k="people" tone="amber" />} title={`${noPin.length} ${noPin.length === 1 ? 'person has' : 'people have'} no PIN yet`} sub={noPin.slice(0, 4).map((p) => p.name).join(', ')} />}
          {!owner && <Row href="/admin?tab=people" lead={<Icon k="person" tone="amber" />} title="No owner marked" sub="Mark the owner (an admin) on People: they get the owner screen" />}
          {c.pending > 0 && <Row href="/sync" lead={<Icon k="sync" tone="blue" />} title={`${c.pending} entr${c.pending === 1 ? 'y' : 'ies'} waiting to sync`} sub="Sent when the phone is online" />}
          {!c.conflict && !floor?.final_requests?.length && !down.length && !noPin.length && owner && !c.pending && <Row lead={<Icon k="back" tone="green" />} title="All in order" sub="Nothing needs the admin right now" />}
        </List>
      </Section>
      <ShiftDesk now={now} />
      <Section title="Set-up">
        <Tiles items={[
          { href: '/admin?tab=people', ic: 'people', title: 'People & rights', sub: 'Add people, roles, owner, rights' },
          { href: '/admin?tab=machines', ic: 'reactor', title: 'Machines', sub: 'Machines, areas, capacity' },
          { href: '/admin?tab=devices', ic: 'devices', title: 'Devices', sub: 'Phones and PCs' },
          { href: '/admin?tab=parties', ic: 'parties', title: 'Parties', sub: 'Suppliers, laser and polish parties' },
          { href: '/admin?tab=utilities', ic: 'forms', title: 'Utility forms', sub: 'Chiller, H2, gas, water' },
          { href: '/admin?tab=observations', ic: 'forms', title: 'Observations', sub: 'Chips on the hourly reading' },
          { href: '/admin?tab=import', ic: 'import', title: 'Import report', sub: 'Kodllin data' },
        ]} />
      </Section>
      <Section title="Stock & records">
        <Tiles items={[
          { href: '/purchase', ic: 'purchase', title: 'Purchase', sub: 'Seeds and blocks bought', show: can('stock.purchase') },
          { href: '/stock', ic: 'stock', title: 'Stock', sub: 'Seeds, blocks, chocolates', show: can('stock.view') },
          { href: '/labels', ic: 'labels', title: 'Labels', sub: 'Print barcode labels', show: can('stock.view') },
          { href: '/maintenance', ic: 'maintenance', title: 'Maintenance', sub: 'Hours, parts changed, repairs', show: true },
          { href: '/load', ic: 'laser', title: 'Laser and polish load', sub: 'What waits, how long, per machine', show: can('laser.view') || can('polish.work') },
          { href: '/backlog', ic: 'laser', title: 'Done at laser (backlog)', sub: 'Old chocolates the laser already finished', show: isPlainAdmin(person, boot) },
          { href: '/hold', ic: 'hold', title: 'Hold pieces', sub: 'Back to stock, scrap, back in', show: can('admin.manage') },
          { href: '/final', ic: 'final', title: 'Final pieces', sub: 'Final details, issue to owner', show: can('final.record') || can('owner.issue') },
          { href: '/dashboard', ic: 'dashboard', title: 'Dashboard', sub: 'Output, machines, downtime', show: can('reports.view') },
          { href: '/economics', ic: 'economics', title: 'Yield, energy & loss', sub: 'Leaderboard, ₹/ct, loss waterfall' },
        ]} />
      </Section>
    </>
  );
}
