'use client';
import { List, Page, Row, Section } from '@/components/ui';
import { DESK_PLACES, deskOf } from '@/lib/desk';
import { useSession } from '@/lib/session';

// places not on this person's bottom bar (owner 08-12-2026)
const PLACES: { href: string; title: string; sub: string; right: string }[] = [
  { href: '/machines', title: 'Machines', sub: 'Every machine, readings, start / end cycle', right: 'machines.view' },
  { href: '/batches', title: 'Batches', sub: 'Where each batch is now', right: 'machines.view' },
  { href: '/laser', title: 'Laser', sub: 'Issue, receive, register', right: 'laser.view' },
  { href: '/polish', title: 'Polish', sub: 'Issue, receive', right: 'polish.work' },
  { href: '/stock', title: 'Stock', sub: 'Seeds, blocks, purchase, labels', right: 'stock.view' },
];

/** More: the places used less often, and who is signed in. */
export default function More() {
  const { person, boot, can, signOutPerson } = useSession();
  const onBar = DESK_PLACES[deskOf(person, boot)]; const places = PLACES.filter((p) => can(p.right) && !onBar.includes(p.href));
  return (
    <Page title="More">
      {places.length > 0 && <Section title="Places"><List>{places.map((p) => <Row key={p.href} href={p.href} title={p.title} sub={p.sub} />)}</List></Section>}
      <Section><List>
        {can('reports.view') && <Row href="/dashboard" title="Dashboard" sub="Output, machines, downtime, stock" />}
        {(can('utility.entry') || can('reports.view')) && <Row href="/utilities" title="Utilities" sub="Chiller, H2 generator, gas, water" />}
        {(can('utility.entry') || can('reports.view')) && <Row href="/cylinders" title="Gas cylinders" sub="Send for refilling with a challan, receive back" />}
        {(can('laser.view') || can('stock.view')) && <Row href="/boxes" title="Boxes" sub="Which chocolates are in which box" />}
        {(can('machine.maintenance') || can('floor.machine_status') || can('reports.view')) && <Row href="/maintenance" title="Maintenance" sub="Machines in maintenance, hours, parts changed, repairs" />}
        {can('stock.view') && <Row href="/scan" title="Scan a piece" sub="Camera or barcode gun" />}
        {(can('stock.view') || can('machines.view')) && <Row href="/final" title="Final pieces · issue to owner" sub="After the final cycle: final details, issue slips" />}
        {(can('reports.view') || can('admin.manage')) && <Row href="/transfers" title="Transfers & issues" sub="History: dept transfers and final issued to owner" />}
        {can('admin.manage') && <Row href="/hold" title="Hold pieces" sub="Pieces taken out of a batch: back to stock, scrap or back in" />}
        <Row href="/sync" title="Sync" sub="Entries waiting or needing review" />
        <Row href="/help" title="Help" sub="Step-by-step for each task" />
        {can('admin.manage') && !onBar.includes('/admin') && <Row href="/admin" title="Admin" sub="People, rights, machines, devices, forms" />}
      </List></Section>
      <Section title="Signed in"><List>
        <Row title={person?.name ?? '—'} sub={`${boot?.device.label ?? ''} · ${boot?.site.name ?? ''}`} right={<span className="font-semibold text-slate-900">Switch</span>}
          onClick={() => void signOutPerson()} ariaLabel="Switch person" chevron={false} />
      </List></Section>
    </Page>
  );
}
