'use client';
// Admin desk (owner 08-12-2026): set-up and checks — people and rights, machines, devices, parties, forms;
// what needs the admin's attention (people without a PIN, machines down, entries that need review).
// Owner 09-12-2026: "admin also can issue, take readings and do all tasks in process" — so the admin desk also holds
// all the work: the lab (readings, cleaning, start), the laser and the polish, one tap to each action.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { List, Row, Section } from '@/components/ui';
import { fmtHours, hoursSince, useFloor } from '@/lib/floor';
import { counts, subscribe } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import LabDesk from './LabDesk';
import LaserDesk from './LaserDesk';
import PolishDesk from './PolishDesk';

export function Tiles({ items }: { items: { href: string; title: string; sub: string; show?: boolean }[] }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {items.filter((x) => x.show !== false).map((x) => (
        <Link key={x.href} href={x.href} className="surface press flex min-h-20 flex-col justify-center rounded-2xl px-4 py-3">
          <span className="font-semibold">{x.title}</span><span className="text-xs text-slate-500">{x.sub}</span></Link>))}
    </div>);
}

export default function AdminDesk({ now }: { now: number }) {
  const { boot, can } = useSession(); const { floor } = useFloor();
  const [c, setC] = useState({ pending: 0, conflict: 0 });
  useEffect(() => { const load = () => { void counts().then(setC); }; load(); return subscribe(load); }, []);
  const noPin = (boot?.people ?? []).filter((p) => !p.has_pin);
  const down = (floor?.machines ?? []).filter((m) => m.state === 'down');
  const owner = (boot?.people ?? []).find((p) => p.owner);
  return (
    <>
      <Section title="Needs attention">
        <List>
          {c.conflict > 0 && <Row href="/sync" tone="red" title={`${c.conflict} entr${c.conflict === 1 ? 'y needs' : 'ies need'} review`} sub="The server refused them: fix or discard" />}
          {down.map((m) => <Row key={m.id} href={`/machine?code=${m.code}`} tone="red" title={`${m.code} in maintenance`} sub={m.down_reason ?? 'Down'} right={fmtHours(hoursSince(m.since, now))} />)}
          {noPin.length > 0 && <Row href="/admin?tab=people" tone="amber" title={`${noPin.length} ${noPin.length === 1 ? 'person has' : 'people have'} no PIN yet`} sub={noPin.slice(0, 4).map((p) => p.name).join(', ')} />}
          {!owner && <Row href="/admin?tab=people" tone="amber" title="No owner marked" sub="Mark the owner (an admin) on People: they get the owner screen" />}
          {c.pending > 0 && <Row href="/sync" tone="blue" title={`${c.pending} entr${c.pending === 1 ? 'y' : 'ies'} waiting to sync`} sub="Sent when the phone is online" />}
          {!c.conflict && !down.length && !noPin.length && owner && !c.pending && <Row tone="green" title="All in order" sub="Nothing needs the admin right now" />}
        </List>
      </Section>
      <LabDesk now={now} />
      {can('laser.view') && <LaserDesk now={now} />}
      {can('polish.work') && <PolishDesk now={now} />}
      <Section title="Set-up">
        <Tiles items={[
          { href: '/admin?tab=people', title: 'People & rights', sub: 'Add people, roles, owner, rights' },
          { href: '/admin?tab=machines', title: 'Machines', sub: 'Machines, areas, capacity' },
          { href: '/admin?tab=devices', title: 'Devices', sub: 'Phones and PCs' },
          { href: '/admin?tab=parties', title: 'Parties', sub: 'Suppliers, laser and polish parties' },
          { href: '/admin?tab=utilities', title: 'Utility forms', sub: 'Chiller, H2, gas, water' },
          { href: '/admin?tab=import', title: 'Import report', sub: 'Kodllin data' },
        ]} />
      </Section>
      <Section title="Stock & records">
        <Tiles items={[
          { href: '/purchase', title: 'Purchase', sub: 'Seeds and blocks bought', show: can('stock.purchase') },
          { href: '/stock', title: 'Stock', sub: 'Seeds, blocks, chocolates', show: can('stock.view') },
          { href: '/labels', title: 'Labels', sub: 'Print barcode labels', show: can('stock.view') },
          { href: '/maintenance', title: 'Maintenance', sub: 'Hours, parts changed, repairs', show: true },
          { href: '/hold', title: 'Hold pieces', sub: 'Back to stock, scrap, back in', show: can('admin.manage') },
          { href: '/final', title: 'Final pieces', sub: 'Final details, issue to owner', show: can('final.record') || can('owner.issue') },
          { href: '/dashboard', title: 'Dashboard', sub: 'Output, machines, downtime', show: can('reports.view') },
        ]} />
      </Section>
    </>
  );
}
