'use client';
import { useEffect, useState } from 'react';
import { List, Page, Row, Section, Tabs } from '@/components/ui';
import { getTheme, setTheme, type ThemeChoice } from '@/lib/theme';
import { DESK_PLACES, deskOf, isOwner, stationAllows, stationOf } from '@/lib/desk';
import { useSession } from '@/lib/session';
import { canLogOut, LogOutButton, useUnsent } from '@/components/AppShell';

// one small icon per row (owner 09-12-2026 "add icons for each tab"), tinted by kind of place
const IC: Record<string, string> = {
  machines: 'M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z',
  batches: 'M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5',
  laser: 'M12 2v6M12 16v6M2 12h6M16 12h6M12 12l7-7M12 12l-7 7',
  polish: 'M4 15h16M6 15l1.5-6h9L18 15M8 19h8M12 5v4',
  stock: 'M3 7l9-4 9 4-9 4-9-4zM3 7v10l9 4 9-4V7M12 11v10',
  dashboard: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  utilities: 'M13 2L4 14h7l-1 8 9-12h-7l1-8z',
  cylinders: 'M9 3h6M10 3v3M14 3v3M7 9a5 5 0 0110 0v10a2 2 0 01-2 2H9a2 2 0 01-2-2V9z',
  boxes: 'M3 8l9-5 9 5v8l-9 5-9-5V8zM3 8l9 5 9-5M12 13v8',
  maintenance: 'M14.7 6.3a4 4 0 00-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 005.4-5.4l-2.5 2.5-2.4-.6-.6-2.4 2.5-2.5z',
  scan: 'M4 7V5a1 1 0 011-1h2M17 4h2a1 1 0 011 1v2M20 17v2a1 1 0 01-1 1h-2M7 20H5a1 1 0 01-1-1v-2M7 12h10',
  final: 'M6 3h12l3 6-9 12L3 9l3-6zM3 9h18M9 3l3 18M15 3l-3 18',
  transfers: 'M7 7h13l-4-4M17 17H4l4 4',
  hold: 'M8 11V6a4 4 0 018 0v5M5 11h14v10H5z',
  sync: 'M20 11a8 8 0 00-14.9-3M4 4v4h4M4 13a8 8 0 0014.9 3M20 20v-4h-4',
  help: 'M12 21a9 9 0 100-18 9 9 0 000 18zM9.5 9a2.5 2.5 0 015 .5c0 1.5-2.5 2-2.5 3.5M12 17h.01',
  admin: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19 12a7 7 0 00-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 00-2-1.2L14 3h-4l-.5 2.6a7 7 0 00-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 005 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 002 1.2L10 21h4l.5-2.6a7 7 0 002-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z',
  receive: 'M12 3v12M7 10l5 5 5-5M4 21h16',
  person: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
};
const TINT: Record<string, string> = {
  machines: 'bg-emerald-50 text-emerald-700', batches: 'bg-sky-50 text-sky-700', laser: 'bg-violet-50 text-violet-700', polish: 'bg-fuchsia-50 text-fuchsia-700',
  stock: 'bg-amber-50 text-amber-700', dashboard: 'bg-indigo-50 text-indigo-700', utilities: 'bg-cyan-50 text-cyan-700', cylinders: 'bg-cyan-50 text-cyan-700',
  boxes: 'bg-amber-50 text-amber-700', maintenance: 'bg-orange-50 text-orange-700', scan: 'bg-sky-50 text-sky-700', final: 'bg-indigo-50 text-indigo-700',
  transfers: 'bg-slate-100 text-slate-700', hold: 'bg-rose-50 text-rose-700', sync: 'bg-emerald-50 text-emerald-700', help: 'bg-slate-100 text-slate-700',
  admin: 'bg-slate-900 text-white', receive: 'bg-amber-50 text-amber-700', person: 'bg-slate-100 text-slate-700',
};
const Ico = ({ k }: { k: string }) => (
  <span aria-hidden className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${TINT[k]}`}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5"><path d={IC[k]} /></svg></span>);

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
      {places.length > 0 && <Section title="Places"><List>{places.map((p) => <Row key={p.href} href={p.href} lead={<Ico k={p.ic} />} title={p.title} sub={p.sub} />)}</List></Section>}
      <Section><List>
        <Row href="/receive" lead={<Ico k="receive" />} title="To receive" sub="Confirm with your PIN the stock handed to you" />
        {/* A4 daily running sheet (owner 21-12-2026): Admin and Owner by role, on any device (a shared Lab phone too) */}
        {ok('/machines/print') && person && (person.role === 'admin' || isOwner(person, boot)) && <Row href="/machines/print" lead={<Ico k="machines" />} title="Print daily sheet (A4)" sub="PE01–PE30 running sheet on one A4 page" />}
        {ok('/dashboard') && can('reports.view') && <Row href="/dashboard" lead={<Ico k="dashboard" />} title="Dashboard" sub="Output, machines, downtime, stock" />}
        {ok('/utilities') && (can('utility.entry') || can('reports.view')) && <Row href="/utilities" lead={<Ico k="utilities" />} title="Utilities" sub="Chiller, H2 generator, gas, water" />}
        {ok('/cylinders') && (can('utility.entry') || can('reports.view')) && <Row href="/cylinders" lead={<Ico k="cylinders" />} title="Gas cylinders" sub="Send for refilling with a challan, receive back" />}
        {ok('/boxes') && (can('laser.view') || can('stock.view')) && <Row href="/boxes" lead={<Ico k="boxes" />} title="Boxes & packets" sub="Which chocolates are in which box, blocks in which packet" />}
        {ok('/maintenance') && (can('machine.maintenance') || can('floor.machine_status') || can('reports.view')) && <Row href="/maintenance" lead={<Ico k="maintenance" />} title="Maintenance" sub="Machines in maintenance, hours, parts changed, repairs" />}
        {ok('/scan') && can('stock.view') && <Row href="/scan" lead={<Ico k="scan" />} title="Scan a piece" sub="Camera or barcode gun" />}
        {ok('/final') && (can('stock.view') || can('machines.view')) && <Row href="/final" lead={<Ico k="final" />} title="Final pieces · issue to owner" sub="After the final cycle: final details, issue slips" />}
        {/* owner 23-12-2026: the owner only (is_owner); no admin, operator, laser or polish person sees it, here or by its address */}
        {isOwner(person, boot) && <Row href="/final-blocks" lead={<Ico k="final" />} title="Final Blocks" sub="Your private master packets and labels" />}
        {ok('/transfers') && (can('reports.view') || can('admin.manage')) && <Row href="/transfers" lead={<Ico k="transfers" />} title="Transfers & issues" sub="History: dept transfers and final issued to owner" />}
        {ok('/hold') && can('admin.manage') && <Row href="/hold" lead={<Ico k="hold" />} title="Hold pieces" sub="Pieces taken out of a batch: back to stock, scrap or back in" />}
        {ok('/economics') && person?.role === 'admin' && <Row href="/economics" lead={<Ico k="dashboard" />} title="Yield, energy & loss" sub="Reactor leaderboard, ₹/ct, colour mix, loss waterfall" />}
        {ok('/overrides') && person?.role === 'admin' && <Row href="/overrides" lead={<Ico k="hold" />} title="Admin overrides" sub="Locked times changed, steps skipped, backlog entries · reason and who" />}
        <Row href="/sync" lead={<Ico k="sync" />} title="Sync" sub="Entries waiting or needing review" />
        <Row href="/help" lead={<Ico k="help" />} title="Help" sub="Step-by-step for each task" />
        {can('admin.manage') && !onBar.includes('/admin') && <Row href="/admin" lead={<Ico k="admin" />} title="Admin" sub="People, rights, machines, devices, forms" />}
      </List></Section>
      {/* light or dark look on this device (owner 10-12-2026); System follows the phone */}
      <Section title="Appearance">
        <Tabs value={theme} onChange={(v) => { setT(v); setTheme(v); }} items={[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]} />
      </Section>
      <Section title="Signed in"><List>
        <Row lead={<Ico k="person" />} title={person?.name ?? '—'} sub={`${boot?.device.label ?? ''} · ${boot?.site.name ?? ''}`} chevron={false} />
        <Row title={<span className="font-semibold text-red-700">Sign out</span>} sub={boot?.device.mode === 'shared' ? 'The next person picks their name and enters their PIN' : 'Enter your PIN to come back in'}
          onClick={() => void signOutPerson()} ariaLabel="Sign out" chevron={false} />
        {canLogOut(person, boot) && <li className="p-3"><LogOutButton unsent={unsent} logOut={() => void signOutDevice()} /></li>}
      </List></Section>
    </Page>
  );
}
