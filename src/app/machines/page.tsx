'use client';
// Machines: every reactor as one tile — the state you need at a glance, tap for the machine. Batches have their own area (/batches).
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import MachineTile from '@/components/floor/MachineTile';
import { Loading, Page, Section } from '@/components/ui';
import { type Machine, useFloor } from '@/lib/floor';
import { useSession } from '@/lib/session';

export default function MachinesPage() {
  const { floor, cached } = useFloor(); const { can, person } = useSession();
  // owner 14-12-2026: owner and admin do not log readings; a tap opens the machine's running data. Floor roles open the reading form.
  const watcher = person?.role === 'admin';
  const [now, setNow] = useState(() => Date.now()); const router = useRouter();
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  // old links to the Growing batches view now go to Batches
  useEffect(() => { if (new URLSearchParams(location.search).get('view') === 'growing') router.replace('/batches'); }, [router]);
  if (!floor) return <Loading text="Loading machines…" hint="First time needs internet" />;
  const groups = new Map<string, Machine[]>();
  for (const m of [...floor.machines].sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }))) groups.set(m.area ?? 'Machines', [...(groups.get(m.area ?? 'Machines') ?? []), m]);
  const running = floor.machines.filter((m) => m.state === 'operational').length;
  const down = floor.machines.filter((m) => m.state === 'down').length;
  return (
    <Page title="Machines" sub={`${running} running${down ? ` · ${down} down` : ''}${cached ? ' · saved copy (offline)' : ''}`} wide>
      {[...groups.entries()].map(([g, ms]) => (
        <Section key={g} title={g}>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {ms.map((m) => <MachineTile key={m.id} m={m} now={now} href={watcher ? `/machine?code=${m.code}&do=running` : m.state === 'operational' && can('floor.reading') ? `/machine?code=${m.code}&do=reading` : `/machine?code=${m.code}`} />)}
          </div>
        </Section>))}
    </Page>
  );
}
