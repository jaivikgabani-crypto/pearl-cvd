'use client';
import Link from 'next/link';
import { type ReactNode, useEffect, useState } from 'react';
import { List, Page, Row, Section, Tabs } from '@/components/ui';
import { getTheme, setTheme, type ThemeChoice } from '@/lib/theme';
import { DESK_PLACES, deskOf, isOwner, mayBoxes, stationAllows, stationOf } from '@/lib/desk';
import { useBoxWaiting } from '@/lib/boxWaiting';
import { useHandovers } from '@/lib/handover';
import { useSession } from '@/lib/session';
import { canLogOut, LogOutButton, useUnsent } from '@/components/AppShell';
import { RecipeLockSettings } from '@/components/RecipeLock';
import PasskeySettings from '@/components/passkey/PasskeySettings';
import Icon from '@/components/Icon';   // one per row (owner 09-12-2026 "add icons for each tab")

// places not on this person's bottom bar (owner 08-12-2026)
const PLACES: { href: string; title: string; sub: string; right: string; ic: string }[] = [
  { href: '/machines', title: 'Machines', sub: 'Every machine, readings, start / end cycle', right: 'machines.view', ic: 'machines' },
  { href: '/batches', title: 'Batches', sub: 'Where each batch is now', right: 'machines.view', ic: 'batches' },
  { href: '/laser', title: 'Laser', sub: 'Issue, receive, register', right: 'laser.view', ic: 'laser' },
  { href: '/polish', title: 'Polish', sub: 'Issue, receive', right: 'polish.work', ic: 'polish' },
  { href: '/stock', title: 'Stock', sub: 'Seeds, blocks, purchase, labels', right: 'stock.view', ic: 'stock' },
];

const Count = ({ n, what }: { n: number; what: string }) => <span className="grid h-6 min-w-6 place-items-center rounded-full bg-red-600 px-1.5 text-xs font-bold tabular-nums text-white" aria-label={`${n} ${what}`}>{n}</span>;
/** lots no Admin has put in their box yet (0177); asked only where the tile shows */
function ToBox({ line }: { line?: boolean }) { const n = useBoxWaiting().data?.lots.length ?? 0; return line ? <>{n > 0 ? `${n} to put in box` : 'What is in which box'}</> : n > 0 ? <Count n={n} what="to put in box" /> : null; }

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
  const admin = person?.role === 'admin', owner = isOwner(person, boot), desk = can('admin.manage') && !onBar.includes('/admin'), plant = can('utility.entry') || can('reports.view'); const { mine: toMe } = useHandovers();
  const tiles: { href: string; title: string; sub: ReactNode; ic: string; show: boolean; badge?: ReactNode }[] = [
    { href: '/receive', title: 'To receive', sub: 'Confirm with your PIN', ic: 'receive', show: true, badge: toMe.length > 0 && <Count n={toMe.length} what="waiting for you" /> },
    { href: '/boxes', title: 'Boxes & packets', sub: <ToBox line />, ic: 'boxes', show: mayBoxes(person, boot), badge: <ToBox /> },
    // A4 daily running sheet (owner 21-12-2026): Admin and Owner by role, on any device (a shared Lab phone too)
    { href: '/machines/print', title: 'Print daily sheet', sub: 'PE01–PE30 on one A4', ic: 'print', show: admin || owner },
    { href: '/dashboard', title: 'Dashboard', sub: 'Output, downtime, stock', ic: 'dashboard', show: can('reports.view') },
  ].filter((t) => t.show && ok(t.href));
  const groups: [string, { href: string; title: string; sub: string; ic: string; show: boolean }[]][] = [
    ['Inventory & Vault', [
      { href: '/hold', title: 'Hold', sub: 'Pieces taken out of a batch', ic: 'hold', show: can('admin.manage') },
      { href: '/hold/custody', title: 'Hold handover', sub: 'Hand held pieces to Deenanath · verify', ic: 'hold', show: can('admin.manage') || can('floor.start_cycle') },
      { href: '/stock?tab=purchases', title: 'Purchases', sub: 'Seeds, blocks and moly bought', ic: 'purchase', show: can('stock.view') },
      { href: '/final', title: 'Final pieces · issue to owner', sub: 'Final details, issue slips', ic: 'final', show: can('stock.view') || can('machines.view') },
      // owner 23-12-2026: the owner only (is_owner); no admin, operator, laser or polish person sees it, here or by its address
      { href: '/final-blocks', title: 'Final Blocks', sub: 'Your private master packets and labels', ic: 'vault', show: owner },
      { href: '/transfers', title: 'Transfers & issues', sub: 'Issues and receives: laser, polish, owner', ic: 'transfers', show: can('reports.view') || can('admin.manage') }]],
    ['Reports & Load', [
      { href: '/economics', title: 'Economics', sub: 'Yield, energy, loss, ₹/ct', ic: 'economics', show: admin },
      { href: '/load', title: 'Laser & polish load', sub: 'What waits and how long', ic: 'laser', show: can('laser.view') || can('polish.work') || can('machines.view') }]],
    ['Plant & Facilities', [
      { href: '/maintenance', title: 'Maintenance', sub: 'Machines down, parts, repairs', ic: 'maintenance', show: can('machine.maintenance') || can('floor.machine_status') || can('reports.view') },
      { href: '/utilities', title: 'Utilities', sub: 'Chiller, H2 generator, gas, water', ic: 'utilities', show: plant },
      { href: '/cylinders', title: 'Gas cylinders', sub: 'Refilling and challans', ic: 'cylinders', show: plant }]],
    ['Admin & System', [
      { href: '/admin?tab=people', title: 'People & devices', sub: 'Rights, machines, devices, forms', ic: 'people', show: desk },
      { href: '/overrides', title: 'Overrides log', sub: 'What was changed, why and by whom', ic: 'override', show: admin },
      { href: '/sync', title: 'Sync', sub: 'Entries waiting or needing review', ic: 'sync', show: true },
      { href: '/admin?tab=import', title: 'History / Kodllin', sub: 'Import from the old app', ic: 'import', show: desk },
      { href: '/help', title: 'Help', sub: 'Step-by-step for each task', ic: 'help', show: true }]]];
  const [theme, setT] = useState<ThemeChoice>('system'); useEffect(() => { setT(getTheme()); }, []);
  return (
    <Page title="More">
      {places.length > 0 && <Section title="Places"><List>{places.map((p) => <Row key={p.href} href={p.href} lead={<Icon k={p.ic} />} title={p.title} sub={p.sub} />)}</List></Section>}
      {/* owner 26-12-2026: what is used most as four tiles, the rest in four groups. Scan is on top of every screen, so it has no row here */}
      <ul className="grid grid-cols-2 gap-3" aria-label="Quick places">{tiles.map((t) => <li key={t.href} className="last:odd:col-span-2">
        <Link href={t.href} className="press surface flex h-full min-h-[92px] flex-col justify-between gap-2 p-3.5">
          <span className="flex items-start justify-between gap-2"><Icon k={t.ic} />{t.badge}</span>
          <span><span className="block font-semibold leading-tight text-slate-900">{t.title}</span><span className="mt-0.5 block text-xs text-slate-600">{t.sub}</span></span></Link></li>)}</ul>
      {groups.map(([title, rows]) => { const mine = rows.filter((r) => r.show && ok(r.href)); return mine.length > 0 && <Section key={title} title={title}><List>{mine.map((r) => <Row key={r.href} href={r.href} lead={<Icon k={r.ic} />} title={r.title} sub={r.sub} />)}</List></Section>; })}
      {/* light or dark look on this device (owner 10-12-2026); System follows the phone */}
      <Section title="Appearance">
        <Tabs value={theme} onChange={(v) => { setT(v); setTheme(v); }} items={[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]} />
      </Section>
      <RecipeLockSettings />
      <PasskeySettings />
      <Section title="Signed in"><List>
        <Row lead={<Icon k="person" />} title={person?.name ?? '—'} sub={`${boot?.device.label ?? ''} · ${boot?.site.name ?? ''}`} chevron={false} />
        <Row lead={<Icon k="signout" />} title={<span className="font-semibold text-red-700">Sign out</span>} sub={boot?.device.mode === 'shared' ? 'The next person picks their name and enters their PIN' : 'Enter your PIN to come back in'}
          onClick={() => void signOutPerson()} ariaLabel="Sign out" chevron={false} />
        {canLogOut(person, boot) && <li className="p-3"><LogOutButton unsent={unsent} logOut={() => void signOutDevice()} /></li>}
      </List></Section>
    </Page>
  );
}
