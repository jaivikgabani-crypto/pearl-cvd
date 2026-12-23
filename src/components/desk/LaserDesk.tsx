'use client';
// Laser desk (owner 08-12-2026): the laser person's home — what waits for the laser, what is at the laser (receive),
// and the few actions they do all day. Every row is one tap to the action.
import { PeCode, PeCodes } from '@/components/PeCode';
import { useState } from 'react';
import LotTitle, { laserLot } from '@/components/LotTitle';
import { Button, Empty, List, Loading, Row, Section, Stat } from '@/components/ui';
import JobWho from '@/components/laser/JobWho';
import MachineSheet, { JobFoot, useMayLoad } from '@/components/laser/MachineSheet';
import { OUTSIDE_EDGE } from '@/components/laser/Outside';
import { fmtHours, hoursSince } from '@/lib/floor';
import { useHandovers } from '@/lib/handover';
import HoldList from '@/components/laser/HoldList';
import { LASER_BOX_LABEL, type LaserJob, useLaser } from '@/lib/laser';
import { chocFacts, laserFacts, useChocPcs } from '@/lib/lotFacts';
import { useSession } from '@/lib/session';

const ago = (h: number) => (h < 48 ? `${Math.max(1, Math.round(h))} h ago` : `${Math.round(h / 24)} days ago`);

export default function LaserDesk({ now }: { now: number }) {
  const { laser, issuedIds } = useLaser(); const { can, person } = useSession(); const { waiting: handWait } = useHandovers();
  const mayLoad = useMayLoad(); const [sheet, setSheet] = useState<string | null>(null);
  // the laser operator only receives what is given to them: no waiting list, no dept transfer (owner 09-12-2026)
  const op = person?.role === 'laser';
  const pcs = useChocPcs([...(laser?.pending ?? []).flatMap((j) => j.inputs.filter((i) => i.piece_type === 'chocolate' && !i.cells?.length).map((i) => i.piece_id)), ...(laser?.chocolates ?? []).filter((c) => c[10] && now - Date.parse(c[10]) < 30 * 86_400_000 && !c[12]).map((c) => c[0])]);
  if (!laser) return <Loading text="Loading laser…" hint="First time needs internet" />;
  const boxed = laser.chocolates.filter((c) => c[12] && c[12] in LASER_BOX_LABEL && !issuedIds.has(c[0])).length;   // BOX-1 / BOX-2, listed by HoldList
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
    const age = hoursSince(j.issued_at, now) ?? 0; const left = j.inputs.filter((i) => i.status === 'pending'); const hand = handWait(j.id);
    const proc = j.processes?.length ? j.processes.join(' + ') : j.operation === 'pkt' ? 'Cutting / PKT' : 'Facing';
    const href = can('laser.receive') || can('laser.supervise') ? `/laser?job=${j.id}` : undefined;
    return <Row key={j.id} href={href} tone={age > laser.alert_hours ? 'red' : j.outside ? 'violet' : 'blue'} edge={j.outside ? OUTSIDE_EDGE : undefined}
      title={<LotTitle lot={laserLot(j)} />}
      sub={<>{laserFacts(left, pcs)}<span className="block">{`${proc}${j.outside ? '' : ` · ${j.to}`}`}<span className="text-slate-500"> · {j.job_no ?? 'New job'}</span></span><PeCodes nos={left.map((i) => i.piece_no)} max={6} /><JobWho job={j} laser={laser} hand={hand} /></>} wrap
      right={<span className={age > laser.alert_hours ? 'font-semibold text-red-700' : ''}>{fmtHours(age)}</span>}
      foot={hand ? undefined : <JobFoot job={j} laser={laser} load={mayLoad(laser, j, false) ? () => setSheet(j.id) : undefined} enter={href && (op || j.outside) ? { href } : undefined} />} />;
  };
  return (
    <>
      <div className={`grid gap-2 ${op ? 'grid-cols-2' : 'grid-cols-3'}`}>
        {!op && <Stat label="Waiting" value={waiting.length + boxed} tone={waiting.length + boxed ? 'amber' : undefined} />}
        <Stat label="At laser" value={at.length} />
        <Stat label="Late" value={late.length} tone={late.length ? 'red' : 'green'} sub={`> ${laser.alert_hours} h`} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        {can('laser.issue') && <Button big full href="/laser?new=1">Issue to laser</Button>}
        {can('stock.view') && <Button big full kind="secondary" href="/scan">Scan a piece</Button>}
        {!op && can('transfer.dept') && <Button full kind="secondary" href="/laser?tab=transfer">Dept transfer</Button>}
        <Button full kind="secondary" href="/laser?tab=register">Register</Button>
      </div>

      {!op && <HoldList now={now} laser={laser} issuedIds={issuedIds} href={can('laser.issue') ? (id) => `/laser?issue=${id}` : undefined} />}
      {!op && (waiting.length > 0 || !boxed) && <Section title={`Waiting for laser, not in a box (${waiting.length})`}>
        {waiting.length === 0 ? <Empty>Nothing waiting. Batches show here when their cycle ends.</Empty> : (
          <List>{waiting.slice(0, 8).map((c) => (
            <Row wrap key={c[0]} href={can('laser.issue') ? `/laser?issue=${c[0]}` : undefined} tone="amber"
              title={<PeCode no={c[1]} hint={{ machine: c[11], run: c[14] }} />}
              sub={`${chocFacts(c, pcs)} · ${c[7] ? 'Final · ' : ''}ended ${ago(hoursSince(c[10]!, now) ?? 0)}`}
              right={can('laser.issue') ? <span className="font-semibold text-sky-700">Issue →</span> : undefined} />))}
            {waiting.length > 8 && <Row href="/laser" title={`${waiting.length - 8} more`} sub="Open Laser" />}
          </List>)}
      </Section>}

      <Section title={`At the laser (${at.length})`}>
        {at.length === 0 ? <Empty>Nothing at the laser.</Empty> : <List>{at.map(jobRow)}</List>}
      </Section>
      {toAccept.length > 0 && <Section title={`Waiting to accept (${toAccept.length})`}><List>{toAccept.map(jobRow)}</List></Section>}
      {onSheet && <MachineSheet job={onSheet} laser={laser} close={() => setSheet(null)} />}
    </>
  );
}
