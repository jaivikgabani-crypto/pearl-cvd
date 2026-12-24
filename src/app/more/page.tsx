'use client';
import { useEffect, useState } from 'react';
import { List, Page, Row, Section, Tabs } from '@/components/ui';
import { getTheme, setTheme, type ThemeChoice } from '@/lib/theme';
import { DESK_PLACES, deskOf, isOwner, stationAllows, stationOf } from '@/lib/desk';
import { useSession } from '@/lib/session';
import { canLogOut, LogOutButton, useUnsent } from '@/components/AppShell';
import Icon from '@/components/Icon';   // one per row (owner 09-12-2026 "add icons for each tab")

// places not on this person's bottom bar (owner 08-12-2026)
const PLACES: { href: string; title: string; sub: string; right: string; ic: string }[] = [
  { href: '/machines', title: 'Machines', sub: 'Every machine, readings, start / end cycle', right: 'machines.view', ic: 'machines' },
  { href: '/batches', title: 'Batches', sub: 'Where each batch is now', right: 'machines.view', ic: 'batches' },
  { href: '/laser', title: 'Laser', sub: 'Issue, receive, register', right: 'laser.view', ic: 'laser' },
  { href: '/polish', title: 'Polish', sub: 'Issue, receive', right: 'polish.work', ic: 'polish' },
  { href: '/stock', title: 'Stock', sub: 'Seeds, blocks, purchase, labels', right: 'stock.view', ic: 'stock' },
];

/** More: the places used less often, and who is signed in. */
export default function More() {
  const { person, boot, can, signOutPerson, signOutDevice } = useSession();
  const unsent = useUnsent(canLogOut(person, boot));
  const bar = DESK_PLACES[deskOf(person, boot)];
  // Polish shares the bar's Laser place (Laser·Polish) when this person can open both (owner 14-12-2026)
  const onBar = bar.includes('/laser') && can('laser.view') && can('polish.work') ? [...bar, '/polish'] : bar;
  // laser / polish people: only the pages of the shared station route table (desk.ts), so nothing here sends them back (audit P1-8)
  const station = stationOf(person, boot); const ok = (href: string) => !station || stationAllows(station, href);
  const places = PLACES.filter((p) => can(p.right) && !onBar.includes(p.href) && ok(p.href));
  const [theme, setT] = useState<ThemeChoice>('system'); useEffect(() => { setT(getTheme()); }, []);
  return (
    <Page title="More">
      {places.length > 0 && <Section title="Places"><List>{places.map((p) => <Row key={p.href} href={p.href} lead={<Icon k={p.ic} />} title={p.title} sub={p.sub} />)}</List></Section>}
      <Section><List>
        <Row href="/receive" lead={<Icon k="receive" />} title="To receive" sub="Confirm with your PIN the stock handed to you" />
        {/* A4 daily running sheet (owner 21-12-2026): Admin and Owner by role, on any device (a shared Lab phone too) */}
        {ok('/machines/print') && person && (person.role === 'admin' || isOwner(person, boot)) && <Row href="/machines/print" lead={<Icon k="print" />} title="Print daily sheet (A4)" sub="PE01–PE30 running sheet on one A4 page" />}
        {ok('/dashboard') && can('reports.view') && <Row href="/dashboard" lead={<Icon k="dashboard" />} title="Dashboard" sub="Output, machines, downtime, stock" />}
        {ok('/utilities') && (can('utility.entry') || can('reports.view')) && <Row href="/utilities" lead={<Icon k="utilities" />} title="Utilities" sub="Chiller, H2 generator, gas, water" />}
        {ok('/cylinders') && (can('utility.entry') || can('reports.view')) && <Row href="/cylinders" lead={<Icon k="cylinders" />} title="Gas cylinders" sub="Send for refilling with a challan, receive back" />}
        {ok('/boxes') && (can('laser.view') || can('stock.view')) && <Row href="/boxes" lead={<Icon k="boxes" />} title="Boxes & packets" sub="Which chocolates are in which box, blocks in which packet" />}
        {ok('/maintenance') && (can('machine.maintenance') || can('floor.machine_status') || can('reports.view')) && <Row href="/maintenance" lead={<Icon k="maintenance" />} title="Maintenance" sub="Machines in maintenance, hours, parts changed, repairs" />}
        {ok('/scan') && can('stock.view') && <Row href="/scan" lead={<Icon k="scan" />} title="Scan a piece" sub="Camera or barcode gun" />}
        {ok('/load') && (can('laser.view') || can('polish.work') || can('machines.view')) && <Row href="/load" lead={<Icon k="laser" />} title="Laser and polish load" sub="What waits and how long, lots per machine and ghanti" />}
        {ok('/final') && (can('stock.view') || can('machines.view')) && <Row href="/final" lead={<Icon k="final" />} title="Final pieces · issue to owner" sub="After the final cycle: final details, issue slips" />}
        {/* owner 23-12-2026: the owner only (is_owner); no admin, operator, laser or polish person sees it, here or by its address */}
        {isOwner(person, boot) && <Row href="/final-blocks" lead={<Icon k="vault" />} title="Final Blocks" sub="Your private master packets and labels" />}
        {ok('/transfers') && (can('reports.view') || can('admin.manage')) && <Row href="/transfers" lead={<Icon k="transfers" />} title="Transfers & issues" sub="History: dept transfers and final issued to owner" />}
        {ok('/hold') && can('admin.manage') && <Row href="/hold" lead={<Icon k="hold" />} title="Hold pieces" sub="Pieces taken out of a batch: back to stock, scrap or back in" />}
        {ok('/economics') && person?.role === 'admin' && <Row href="/economics" lead={<Icon k="economics" />} title="Yield, energy & loss" sub="Reactor leaderboard, ₹/ct, colour mix, loss waterfall" />}
        {ok('/overrides') && person?.role === 'admin' && <Row href="/overrides" lead={<Icon k="override" />} title="Admin overrides" sub="Locked times changed, steps skipped, backlog entries · reason and who" />}
        <Row href="/sync" lead={<Icon k="sync" />} title="Sync" sub="Entries waiting or needing review" />
        <Row href="/help" lead={<Icon k="help" />} title="Help" sub="Step-by-step for each task" />
        {can('admin.manage') && !onBar.includes('/admin') && <Row href="/admin" lead={<Icon k="admin" />} title="Admin" sub="People, rights, machines, devices, forms" />}
      </List></Section>
      {/* light or dark look on this device (owner 10-12-2026); System follows the phone */}
      <Section title="Appearance">
        <Tabs value={theme} onChange={(v) => { setT(v); setTheme(v); }} items={[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]} />
      </Section>
      <Section title="Signed in"><List>
        <Row lead={<Icon k="person" />} title={person?.name ?? '—'} sub={`${boot?.device.label ?? ''} · ${boot?.site.name ?? ''}`} chevron={false} />
        <Row lead={<Icon k="signout" />} title={<span className="font-semibold text-red-700">Sign out</span>} sub={boot?.device.mode === 'shared' ? 'The next person picks their name and enters their PIN' : 'Enter your PIN to come back in'}
          onClick={() => void signOutPerson()} ariaLabel="Sign out" chevron={false} />
        {canLogOut(person, boot) && <li className="p-3"><LogOutButton unsent={unsent} logOut={() => void signOutDevice()} /></li>}
      </List></Section>
    </Page>
  );
}
