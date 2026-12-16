'use client';
// Owner desk (owner 08-12-2026): the whole factory on one screen — floor now, laser and polish, hold and final pieces
// waiting to be handed over, and what needs attention. Owner 09-12-2026: the numbers read in plain words (Insights). All rights: every place is one tap away.
import { useEffect, useState } from 'react';
import { List, Row, Section, Stat } from '@/components/ui';
import { jobName } from '@/lib/batchName';
import { kvGet, kvSet } from '@/lib/db';
import { fmtHours, hoursSince, readingAge, useFloor } from '@/lib/floor';
import { useLaser } from '@/lib/laser';
import { usePolish } from '@/lib/polish';
import { supabase } from '@/lib/supabase';
import { Tiles } from './AdminDesk';
import Insights from './Insights';

interface Dash7 {
  now: { batches_waiting: number; laser_jobs: number; laser_late: number; polish_jobs: number; polish_late: number; hold: number; finished: number; finished_ct: number };
  output: { cycles: number; growth_rate: number | null; net_weight: number; final_cycles: number };
  issued: { issues: number; pieces: number; weight: number };
  stock: Record<'seeds' | 'blocks' | 'chocolates', { n: number; ct: number }>;
}
const ct = (v: number | null | undefined) => `${(v ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })} ct`;
const READING_OVERDUE_H = 4;

export default function OwnerDesk({ now }: { now: number }) {
  const { floor } = useFloor(); const { laser } = useLaser(); const { board } = usePolish();
  const [d, setD] = useState<Dash7 | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      const cached = await kvGet<Dash7>('dash_7'); if (cached && live) setD(cached);
      if (!navigator.onLine) return;
      const { data } = await supabase().rpc('dashboard', { p_days: 7 });
      if (data && live) { setD(data as Dash7); await kvSet('dash_7', data); }
    })();
    return () => { live = false; };
  }, []);
  const ms = floor?.machines ?? [];
  const running = ms.filter((m) => m.state === 'operational'); const down = ms.filter((m) => m.state === 'down');
  const free = ms.filter((m) => m.state === 'available' && !m.batch);
  const overdue = running.filter((m) => { const { h } = readingAge(m, now); return h == null || h > READING_OVERDUE_H; });
  const laserLate = (laser?.pending ?? []).filter((j) => (hoursSince(j.issued_at, now) ?? 0) > (laser?.alert_hours ?? 24));
  const polishLate = (board?.open ?? []).filter((j) => (hoursSince(j.issued_at, now) ?? 0) > 24);
  // before the first sync there is nothing to count: show — everywhere and say so, never a green "all fine" (plan 16-12-2026)
  const loaded = !!floor && ms.length > 0;
  const calm = loaded && !down.length && !overdue.length && !laserLate.length && !polishLate.length;
  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Running" value={loaded ? `${running.length}/${ms.length}` : '—'} sub="machines" tone={loaded ? 'green' : undefined} />
        <Stat label="Down" value={loaded ? down.length : '—'} tone={down.length ? 'red' : undefined} sub={loaded ? `${free.length} free` : 'not synced yet'} />
        <Stat label="At laser" value={laser ? laser.pending.length : '—'} tone={laserLate.length ? 'red' : undefined} sub={!laser ? 'not synced yet' : laserLate.length ? `${laserLate.length} late` : 'none late'} />
        <Stat label="At polish" value={board ? board.open.length : '—'} tone={polishLate.length ? 'red' : undefined} sub={!board ? 'not synced yet' : polishLate.length ? `${polishLate.length} late` : 'none late'} />
      </div>

      <Section title="Needs attention">
        <List>
          {down.map((m) => <Row key={m.id} href={`/machine?code=${m.code}`} tone="red" title={`${m.code} in maintenance`} sub={m.down_reason ?? 'Down'} right={fmtHours(hoursSince(m.since, now))} />)}
          {overdue.length > 0 && <Row href="/machines" tone="amber" title={`${overdue.length} running machine${overdue.length === 1 ? '' : 's'} without a reading for ${READING_OVERDUE_H} h`} sub={overdue.map((m) => m.code).join(', ')} />}
          {laserLate.length > 0 && <Row href="/laser" tone="red" title={`${laserLate.length} laser job${laserLate.length === 1 ? '' : 's'} late`} sub={laserLate.map((j) => jobName(j.inputs, j.job_no)).join(', ')} />}
          {polishLate.length > 0 && <Row href="/polish" tone="red" title={`${polishLate.length} polish job${polishLate.length === 1 ? '' : 's'} late`} sub={polishLate.map((j) => jobName(j.names, j.job_no)).join(', ')} />}
          {!loaded && <Row href="/sync" tone="amber" title="Not synced yet" sub="Connect to load live machine status" />}
          {calm && <Row tone="green" title="All running smoothly" sub="No machine down, readings up to date, nothing late" />}
        </List>
      </Section>

      <Insights now={now} />

      <Section title="Pieces">
        <List>
          <Row href="/final" tone="violet" title="Final pieces in hand" sub={d ? `${d.now.finished} pcs · ${ct(d.now.finished_ct)} · issue to owner` : 'Final details, issue to owner'} />
          <Row href="/hold" tone="amber" title="Hold" sub={d ? `${d.now.hold} pcs taken out of batches` : 'Pieces taken out of batches'} />
          <Row href="/batches" tone="blue" title="Batches waiting for a machine" sub={d ? `${d.now.batches_waiting}` : '—'} />
          <Row href="/stock" title="Stock" sub={d ? `${d.stock.seeds.n} seeds ${ct(d.stock.seeds.ct)} · ${d.stock.blocks.n} blocks ${ct(d.stock.blocks.ct)}` : 'Seeds, blocks, chocolates'} />
        </List>
      </Section>

      <Section title="Everything">
        <Tiles items={[
          { href: '/purchase', title: 'Purchase', sub: 'Seeds and blocks' },
          { href: '/machines', title: 'Machines', sub: 'Every machine' },
          { href: '/laser', title: 'Laser', sub: 'Issue, receive, loss' },
          { href: '/polish', title: 'Polish', sub: 'Issue, receive' },
          { href: '/final', title: 'Issue to owner', sub: 'Hand-over slips' },
          { href: '/admin', title: 'Admin', sub: 'People, rights, set-up' },
          { href: '/dashboard', title: 'Dashboard', sub: 'Per day, per machine, downtime' },
        ]} />
      </Section>
    </>
  );
}
