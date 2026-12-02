'use client';
// Machines: every reactor as one tile — the state you need at a glance, tap for the machine. Growing batches as a second view.
import { useEffect, useState } from 'react';
import GrowingBatches from '@/components/floor/GrowingBatches';
import MachineTile from '@/components/floor/MachineTile';
import { Page, Section, Tabs } from '@/components/ui';
import { type Machine, useFloor } from '@/lib/floor';
import { useSession } from '@/lib/session';

export default function MachinesPage() {
  const { floor, cached } = useFloor(); const { can } = useSession();
  const [now, setNow] = useState(() => Date.now()); const [view, setView] = useState<'board' | 'growing'>('board');
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  // keep the open tab in the address so Back from a batch returns to Growing batches
  useEffect(() => { if (new URLSearchParams(location.search).get('view') === 'growing') setView('growing'); }, []);
  const pick = (v: 'board' | 'growing') => { setView(v); history.replaceState(null, '', v === 'growing' ? '/machines?view=growing' : '/machines'); };
  if (!floor) return <p className="p-6 text-slate-500">Loading machines… (first time needs internet)</p>;
  const groups = new Map<string, Machine[]>();
  for (const m of [...floor.machines].sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }))) groups.set(m.area ?? 'Machines', [...(groups.get(m.area ?? 'Machines') ?? []), m]);
  const running = floor.machines.filter((m) => m.state === 'operational').length;
  const down = floor.machines.filter((m) => m.state === 'down').length;
  return (
    <Page title="Machines" sub={`${running} running${down ? ` · ${down} down` : ''}${cached ? ' · saved copy (offline)' : ''}`} wide>
      <Tabs value={view} onChange={pick} items={[['board', 'All machines'], ['growing', `Growing batches (${running})`]]} />
      {view === 'growing' ? <GrowingBatches machines={floor.machines} now={now} /> : [...groups.entries()].map(([g, ms]) => (
        <Section key={g} title={g}>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {ms.map((m) => <MachineTile key={m.id} m={m} now={now} href={m.state === 'operational' && can('floor.reading') ? `/machine?code=${m.code}&do=reading` : `/machine?code=${m.code}`} />)}
          </div>
        </Section>))}
    </Page>
  );
}
