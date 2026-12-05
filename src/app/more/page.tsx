'use client';
import { List, Page, Row, Section } from '@/components/ui';
import { useSession } from '@/lib/session';

/** More: the places used less often, and who is signed in. */
export default function More() {
  const { person, boot, can, signOutPerson } = useSession();
  return (
    <Page title="More">
      <Section><List>
        {can('reports.view') && <Row href="/dashboard" title="Dashboard" sub="Output, machines, downtime, stock" />}
        {(can('utility.entry') || can('reports.view')) && <Row href="/utilities" title="Utilities" sub="Chiller, H2 generator, gas, water" />}
        {can('stock.view') && <Row href="/scan" title="Scan a piece" sub="Camera or barcode gun" />}
        {(can('stock.view') || can('machines.view')) && <Row href="/final" title="Final pieces · issue to owner" sub="After the final cycle: final details, issue slips" />}
        {(can('stock.view') || can('machines.view')) && <Row href="/hold" title="Hold pieces" sub="Pieces taken out of a batch: back to stock, scrap or back in" />}
        <Row href="/sync" title="Sync" sub="Entries waiting or needing review" />
        <Row href="/help" title="Help" sub="Step-by-step for each task" />
        {can('admin.manage') && <Row href="/admin" title="Admin" sub="People, rights, machines, devices, forms" />}
      </List></Section>
      <Section title="Signed in"><List>
        <Row title={person?.name ?? '—'} sub={`${boot?.device.label ?? ''} · ${boot?.site.name ?? ''}`} right={<span className="font-semibold text-slate-900">Switch</span>}
          onClick={() => void signOutPerson()} ariaLabel="Switch person" chevron={false} />
      </List></Section>
    </Page>
  );
}
