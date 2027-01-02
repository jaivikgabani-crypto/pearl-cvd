'use client';
// Laser desk (owner 08-12-2026): the laser person's home — what waits for the laser, what is at the laser (receive),
// and the few actions they do all day. Every row is one tap to the action.
import { useState } from 'react';
import LotCard, { LotList } from '@/components/LotCard';
import { ChocCard } from '@/components/StockCards';
import { laserLot } from '@/components/LotTitle';
import { Button, Empty, Loading, Section, Stat } from '@/components/ui';
import JobWho, { jobTask } from '@/components/laser/JobWho';
import MachineSheet, { JobFoot, useMayLoad } from '@/components/laser/MachineSheet';
import { hoursSince } from '@/lib/floor';
import { useHandovers } from '@/lib/handover';
import HoldList from '@/components/laser/HoldList';
import { inLaserBox, jobFor, type LaserJob, useLaser } from '@/lib/laser';
import { laserStats, useChocPcs } from '@/lib/lotFacts';
import { useSession } from '@/lib/session';

export default function LaserDesk({ now, part }: { now: number; /** which Today tab asks (page.tsx) */ part: 'active' | 'summary' }) {
  const { laser, issuedIds } = useLaser(); const { can, person } = useSession(); const { waiting: handWait } = useHandovers();
  const mayLoad = useMayLoad(); const [sheet, setSheet] = useState<string | null>(null);
  // the laser operator only receives what is given to them: no waiting list, no dept transfer (owner 09-12-2026)
  const op = person?.role === 'laser';
  const pcs = useChocPcs([...(laser?.pending ?? []).flatMap((j) => j.inputs.filter((i) => i.piece_type === 'chocolate' && !i.cells?.length).map((i) => i.piece_id)), ...(laser?.chocolates ?? []).filter((c) => c[10] && now - Date.parse(c[10]) < 30 * 86_400_000 && !c[12]).map((c) => c[0])]);
  if (!laser) return <Loading text="Loading laser…" hint="First time needs internet" />;
  const boxed = laser.chocolates.filter((c) => inLaserBox(c[12]) && !issuedIds.has(c[0])).length;   // Laser Box / Hold for Laser, listed by HoldList
  const waiting = laser.chocolates.filter((c) => c[10] && now - new Date(c[10]).getTime() < 30 * 86_400_000 && !c[12] && !issuedIds.has(c[0]))
    .sort((a, b) => String(a[10]).localeCompare(String(b[10])));
  // one shared laser: day and night see the same jobs (22-12-2026, was own jobs only 20-12-2026); outside parties' jobs last, with their badge
  const jobs = [...laser.pending].sort((a, b) => Number(a.outside) - Number(b.outside) || a.issued_at.localeCompare(b.issued_at));
  const at = jobs.filter((j) => !handWait(j.id));
  // not accepted yet: nothing to receive or load; a laser person already has these as Accept cards on top of the page
  const toAccept = jobs.filter((j) => { const h = handWait(j.id); return h && !(op && h.status !== 'rejected'); });
  const onSheet = jobs.find((j) => j.id === sheet);
  const late = jobs.filter((j) => (hoursSince(j.issued_at, now) ?? 0) > laser.alert_hours);
  const jobRow = (j: LaserJob) => {
    const left = j.inputs.filter((i) => i.status === 'pending'); const hand = handWait(j.id);
    const href = can('laser.receive') || can('laser.supervise') ? `/laser?job=${j.id}` : undefined;
    return <LotCard key={j.id} href={href} lot={laserLot(j)} stats={laserStats(left, pcs, left.length === j.inputs.length ? j.input_weight : null)} age={{ h: hoursSince(j.issued_at, now), limit: laser.alert_hours }} outside={j.outside}
      task={jobTask(j, j.operation === 'pkt' ? 'Cutting / PKT' : 'Facing')} who={jobFor(j, laser.accepted?.[j.id])} pills={<JobWho job={j} laser={laser} hand={hand} />} refNo={j.job_no ?? 'New job'}
      foot={hand ? undefined : <JobFoot job={j} laser={laser} load={mayLoad(laser, j, false) ? () => setSheet(j.id) : undefined} enter={href && (op || j.outside) ? { href } : undefined} />} />;
  };
  return (
    <>
      {part === 'summary' && <div className={`grid gap-2 ${op ? 'grid-cols-2' : 'grid-cols-3'}`}>
        {!op && <Stat icon="boxes" label="Waiting" value={waiting.length + boxed} tone={waiting.length + boxed ? 'amber' : undefined} />}
        <Stat icon="laser" label="At laser" value={at.length} />
        <Stat icon="overdue" label="Late" value={late.length} tone={late.length ? 'red' : 'green'} sub={`> ${laser.alert_hours} h`} />
      </div>}
      {part === 'active' && <>
      <div className="grid grid-cols-2 gap-2">
        {can('laser.issue') && <Button big full href="/laser?new=1">Issue to laser</Button>}
        {can('stock.view') && <Button big full kind="secondary" href="/scan">Scan a piece</Button>}
        {!op && can('transfer.dept') && <Button full kind="secondary" href="/laser?tab=transfer">Dept transfer</Button>}
        <Button full kind="secondary" href="/laser?tab=register">Register</Button>
      </div>

      {!op && <HoldList now={now} laser={laser} issuedIds={issuedIds} href={can('laser.issue') ? (id) => `/laser?issue=${id}` : undefined} />}
      {!op && (waiting.length > 0 || !boxed) && <Section title={`Waiting for laser, not in a box (${waiting.length})`}>
        {waiting.length === 0 ? <Empty>Nothing waiting. Batches show here when their cycle ends.</Empty> : (
          <div className="grid gap-3"><LotList>{waiting.slice(0, 8).map((c) => <ChocCard key={c[0]} c={c} pcs={pcs} now={now} href={can('laser.issue') ? `/laser?issue=${c[0]}` : undefined} />)}</LotList>
            {waiting.length > 8 && <Button full kind="secondary" href="/laser">{waiting.length - 8} more in Laser</Button>}</div>)}
      </Section>}

      <Section title={`At the laser (${at.length})`}>
        {at.length === 0 ? <Empty>Nothing at the laser.</Empty> : <LotList>{at.map(jobRow)}</LotList>}
      </Section>
      {toAccept.length > 0 && <Section title={`Waiting to accept (${toAccept.length})`}><LotList>{toAccept.map(jobRow)}</LotList></Section>}
      </>}
      {onSheet && <MachineSheet job={onSheet} laser={laser} close={() => setSheet(null)} />}
    </>
  );
}
