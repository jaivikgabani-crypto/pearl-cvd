'use client';
import OwnerLooks from '@/components/OwnerLooks';
import { PeCode } from '@/components/PeCode';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import Issue from '@/components/laser/Issue';
import LossReport from '@/components/laser/LossReport';
import Receive from '@/components/laser/Receive';
import Register from '@/components/laser/Register';
import SentLot, { type Sent } from '@/components/SentLot';
import IssueHistory from '@/components/IssueHistory';
import Transfer from '@/components/laser/Transfer';
import Machines from '@/components/laser/Machines';
import Incoming from '@/components/Incoming';
import OneChallan from '@/components/OneChallan';
import { ResultPeek } from '@/components/ResultThumb';
import OwnerEfficiency from '@/components/OwnerEfficiency';
import JobWho, { jobTask } from '@/components/laser/JobWho';
import MachineSheet, { JobFoot, useMayLoad } from '@/components/laser/MachineSheet';
import { WhoChips, whoKeeps, type Who } from '@/components/laser/Outside';
import { hoursSince } from '@/lib/floor';
import { DEPT_KINDS, ofKinds, useHandovers } from '@/lib/handover';
import HoldList from '@/components/laser/HoldList';
import { inLaserBox, jobFor, type LaserJob, piecesText, refreshLaser, useLaser } from '@/lib/laser';
import { laserStats, listStats, useChocPcs } from '@/lib/lotFacts';
import { usePacketBoard } from '@/lib/packets';
import { boxTitle, ROLE_NAME, roleOf } from '@/lib/boxRole';
import LotCard, { LotBanner, LotList } from '@/components/LotCard';
import { ChocCard } from '@/components/StockCards';
import LotTitle, { laserLot } from '@/components/LotTitle';
import { Button, Empty, Loading, Page, Tabs } from '@/components/ui';
import Find from '@/components/Find';
import { batchText } from '@/lib/batchName';
import { weigh } from '@/lib/facts';
import { chocFind, findIn, jobFind, meanOf } from '@/lib/search';
import { useSession } from '@/lib/session';
import ProcessSwitch from '@/components/ProcessSwitch';
import StationScan from '@/components/StationScan';
import { keep, kept, useKept } from '@/lib/keep';
import { isOwner, mayAct, mayBoxes } from '@/lib/desk';

type Tab = 'history' | 'pending' | 'issue' | 'transfer' | 'register' | 'loss' | 'machines';
const OP = { facing: 'Facing', pkt: 'Cutting / PKT' } as const;

function LaserInner() {
  const { laser, issuedIds } = useLaser(); const { can: canP, person, boot } = useSession();
  const can = (k: string) => k === 'reports.view' ? canP(k) : mayAct(person?.role, isOwner(person, boot), k) && canP(k); const { waiting: handWait } = useHandovers();
  const op = person?.role === 'laser';   // laser operator: no waiting list, no dept transfer (owner 09-12-2026)
  // ?issue=<chocolate id> (from "Send to laser" on a batch): open Issue with that chocolate already picked
  const sp = useSearchParams(); const router = useRouter(); const fromLink = sp.get('issue'); const piecesOf = sp.get('pieces');
  // ?new=1 · ?tab=transfer|register · ?job=<id> (from the laser desk, owner 08-12-2026)
  const tabParam = sp.get('tab'); const deep = sp.get('new') !== null || !!tabParam || !!sp.get('job');
  const [tab, setTab] = useState<Tab>(fromLink || piecesOf || sp.get('new') !== null ? 'issue' : tabParam === 'transfer' || tabParam === 'register' || tabParam === 'loss' || tabParam === 'history' || tabParam === 'machines' ? tabParam : deep ? 'pending' : kept<Tab>('laser.tab', 'pending'));
  const packets = usePacketBoard();   // packets in the Laser Box (issue first) are listed on top of Pending
  // the list tab (Pending / Register / Loss report) comes back after opening a job and pressing Back (owner 14-12-2026)
  useEffect(() => { if (tab === 'pending' || tab === 'register' || tab === 'loss' || tab === 'history' || tab === 'machines') keep('laser.tab', tab); }, [tab]);
  const [jobId, setJobId] = useState<string | null>(sp.get('job')); const [hand, setHand] = useState<string | null>(null); const [scan, setScan] = useState<string | undefined>(); const [sent, setSent] = useState<Sent | null>(null);
  const [find, setFind] = useState('');
  const [pre, setPre] = useState<string | null>(fromLink); const mayLoad = useMayLoad(); const [sheet, setSheet] = useState<string | null>(null);
  // ?batch=<no>&end=<iso> (asked right after ending a cycle): wait for that new chocolate to reach the server, then open Issue with it
  const forBatch = sp.get('batch'); const forEnd = sp.get('end');
  const fresh = forBatch && laser ? laser.chocolates.find((c) => c[8] === forBatch && (!forEnd || (c[10] && Math.abs(Date.parse(c[10]) - Date.parse(forEnd)) < 60_000)) && !issuedIds.has(c[0])) : undefined;
  useEffect(() => { if (fresh && !pre) { setPre(fresh[0]); setTab('issue'); } }, [fresh, pre]);
  const [waitTries, setWaitTries] = useState(0);
  useEffect(() => {
    if (!forBatch || fresh || waitTries > 40) return;
    const t = setTimeout(() => { if (navigator.onLine) void refreshLaser(true); setWaitTries((n) => n + 1); }, waitTries ? 3000 : 800);
    return () => clearTimeout(t);
  }, [forBatch, fresh, waitTries]);
  const [now, setNow] = useState(() => Date.now()); const [who, setWho] = useKept<Who>('laser.who', 'all');
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  const chocPcs = useChocPcs([...(laser?.pending ?? []).flatMap((j) => j.inputs.filter((i) => i.piece_type === 'chocolate' && !i.cells?.length).map((i) => i.piece_id)),
    ...(laser?.chocolates ?? []).filter((c) => inLaserBox(c[12], 'laser') || (c[10] && now - Date.parse(c[10]) < 30 * 86_400_000 && !c[12])).map((c) => c[0])]);
  if (!laser) return <Loading text="Loading laser…" hint="First time needs internet" />;
  const job = laser.pending.find((j) => j.id === jobId);
  const close = () => { setTab('pending'); setPre(null); setJobId(null); setScan(undefined); if (fromLink || forBatch || piecesOf || deep) router.replace('/laser'); };
  if (sent) return <SentLot s={sent} where="the laser" next={laser.pending.some((j) => j.id === jobId) ? () => setSent(null) : undefined} done={() => { setSent(null); close(); }} />;
  if (job) return <Receive job={job} laser={laser} done={close} onSent={(s) => { setSent(s); window.scrollTo({ top: 0 }); }} />;
  if ((tab === 'issue' || tab === 'transfer') && isOwner(person, boot)) return <Page title="Laser"><OwnerLooks what={tab === 'issue' ? 'Issue to laser' : 'Department transfer'} back={close} /></Page>;
  if (forBatch && !fresh && !pre) return (
    <Page title="Issue to laser" action={<Button kind="ghost" onClick={close}>Close</Button>}>
      <div role="status" className="surface rounded-2xl p-6 text-center">
        <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-slate-300 border-t-sky-600 motion-reduce:animate-none" aria-hidden />
        <p className="mt-4 text-lg font-semibold">Getting the {forBatch} chocolate ready…</p>
        <p className="mt-1 text-slate-600">{waitTries > 40 ? 'It is taking long. Close and find it under “Waiting for laser” in a minute.'
          : typeof navigator !== 'undefined' && !navigator.onLine ? 'No internet: it will be here once the cycle end is sent.' : 'Saving the cycle end on the server. This takes a few seconds.'}</p>
      </div>
    </Page>);
  if (tab === 'issue') return <Page title="Issue to laser" back={undefined} action={<Button kind="ghost" onClick={close}>Close</Button>}><Issue key={pre ?? 'new'} scan={scan} laser={laser} issuedIds={issuedIds} preselect={pre} batchId={piecesOf} done={close} /></Page>;
  if (tab === 'transfer' && can('transfer.dept')) return <Page title="Department transfer" action={<Button kind="ghost" onClick={close}>Close</Button>}><Transfer laser={laser} done={close} /></Page>;
  // chocolates from cycles ended in the last 30 days, not yet issued: waiting for the laser (owner 05-12-2026)
  const open = laser.chocolates.filter((c) => c[10] && !issuedIds.has(c[0]));
  // a chocolate kept in a storage box is stored, not waiting (owner 09-12-2026: only the current ones listed); it is issued by scan / search
  const isCurrent = (c: (typeof open)[number]) => now - new Date(c[10]!).getTime() < 30 * 86_400_000 && !c[12];
  const waiting = open.filter(isCurrent).sort((a, b) => String(b[10]).localeCompare(String(a[10])));
  // older chocolates not yet lasered (e.g. old stock entered later, owner 09-12-2026): oldest first
  const older = open.filter((c) => !isCurrent(c) && !inLaserBox(c[12])).sort((a, b) => String(a[10]).localeCompare(String(b[10])));
  // Laser Box (owner 20-12-2026, by role 27-12-2026): its lots are listed on top and go out before Hold for Laser
  const first = laser.chocolates.filter((c) => inLaserBox(c[12], 'laser') && !issuedIds.has(c[0]));
  const firstPkts = (packets ?? []).filter((b) => roleOf(b.in_box_no) === 'laser' && b.items.length > 0);
  const hold = laser.chocolates.filter((c) => inLaserBox(c[12], 'hold_laser') && !issuedIds.has(c[0])).length;
  const chocRow = (c: (typeof waiting)[number]) => <ChocCard key={c[0]} c={c} pcs={chocPcs} now={now} onClick={can('laser.issue') ? () => { setPre(c[0]); setTab('issue'); } : undefined} />;
  // the Find box narrows the lists below, never the counts of the day
  const late = laser.pending.filter((j) => (hoursSince(j.issued_at, now) ?? 0) > laser.alert_hours).length;
  const inOrder = [...laser.pending].sort((a, b) => a.issued_at.localeCompare(b.issued_at));
  const at = inOrder.filter((j) => !handWait(j.id));
  // not accepted yet: nothing to receive or load; a laser person already has these as Accept cards on top (rejected ones have no card)
  const toAccept = inOrder.filter((j) => { const h = handWait(j.id); return h && !(op && h.status !== 'rejected'); });
  const onSheet = laser.pending.find((j) => j.id === sheet);
  const jobRow = (j: LaserJob) => {
    const left = j.inputs.filter((i) => i.status === 'pending'); const hand = handWait(j.id);
    const choc = j.inputs.find((i) => i.piece_type === 'chocolate'); const go = can('laser.receive') || can('laser.supervise') ? () => setJobId(j.id) : undefined;
    return <LotCard key={j.id} onClick={go} lot={laserLot(j)} stats={laserStats(left, chocPcs, left.length === j.inputs.length ? j.input_weight : null)} age={{ h: hoursSince(j.issued_at, now), limit: laser.alert_hours }} outside={j.outside} waiting={!!hand}
      lead={choc ? <ResultPeek still kind="chocolate" id={choc.piece_id} label={choc.code ?? 'Chocolate'} /> : undefined}
      // name = what is in the job (owner 23-12-2026); the LJ no. is only for paperwork, small at the end
      task={jobTask(j, OP[j.operation])} who={jobFor(j, laser.accepted?.[j.id])} pills={<JobWho job={j} laser={laser} hand={hand} />} refNo={j.job_no ?? 'New job (no. on sync)'}
      foot={hand ? undefined : <JobFoot job={j} laser={laser} load={mayLoad(laser, j, false) ? () => setSheet(j.id) : undefined} enter={go && (op || j.outside) ? { onClick: go } : undefined} />} />;
  };
  return (
    <Page wide title="Laser" sub={`${at.length} job${at.length === 1 ? '' : 's'} at the laser${at.length < laser.pending.length ? ` · ${laser.pending.length - at.length} to accept` : ''}${late ? ` · ${late} late` : ''}`}
      action={can('laser.issue') ? <Button onClick={() => setTab('issue')}>Issue</Button> : undefined}>
      <ProcessSwitch on="laser" />
      <StationScan dept="laser" kinds={(h) => ofKinds([h], DEPT_KINDS.laser).length > 0} onHand={setHand} onJob={setJobId} onIssue={can('laser.issue') ? (raw) => { setPre(null); setScan(raw); setTab('issue'); } : undefined}
        jobs={laser.pending.map((j) => ({ id: j.id, no: j.job_no, pieces: j.inputs.filter((i) => i.status === 'pending').map((i) => ({ id: i.piece_id, no: i.piece_no, type: i.piece_type, code: i.code, machine: i.machine, run: i.run })) }))} />
      <Incoming compact noScan focus={hand} kinds={DEPT_KINDS.laser} />
      <Tabs value={tab} onChange={setTab} items={[['pending', `Pending (${laser.pending.length})`], ['machines', 'Machines'], ['history', 'History'], ['register', 'Register'], ...(can('reports.view') ? [['loss', 'Loss report']] as [Tab, string][] : [])]} />
      {tab === 'pending' && <Find value={find} onChange={setFind} />}
      {tab === 'pending' && isOwner(person, boot) && <OwnerEfficiency station="laser" />}
      {/* active jobs first (owner 20-12-2026): At the laser sits right under the tabs, the lists still to issue come after it */}
      {tab === 'pending' && <section aria-label="At the laser">
        <LotBanner on="work" title="At the laser" count={at.length} note="Issued and accepted, being worked on." />
        {at.some((j) => j.outside) && <div className="mb-2"><WhoChips value={who} onChange={setWho} /></div>}
        {at.length === 0 ? <Empty>Nothing at the laser.</Empty> : <LotList cols>{findIn(find, at.filter((j) => whoKeeps(who, j.outside)), jobFind).map(jobRow)}</LotList>}
      </section>}
      {tab === 'pending' && toAccept.length > 0 && (
        <section aria-label="Waiting to accept">
          <LotBanner on="wait" title="Waiting to accept" count={toAccept.length} note="Issued, not accepted with a PIN yet." />
          <LotList cols>{findIn(find, toAccept, jobFind).map(jobRow)}</LotList>
        </section>)}
      {tab === 'pending' && (first.length > 0 || firstPkts.length > 0) && (
        <section aria-label={ROLE_NAME.laser}>
          <LotBanner on="wait" title={ROLE_NAME.laser} count={first.length + firstPkts.length} note={`Issue these first${hold ? `, before the ${hold} lot${hold === 1 ? '' : 's'} in ${ROLE_NAME.hold_laser}` : ''}.`} />
          <LotList cols>{findIn(find, first, chocFind).map(chocRow)}{findIn(find, firstPkts, (b) => ({ texts: [b.box_no, b.name, ...b.items.flatMap((i) => [i.no, batchText(i.machine, i.run)])], pcs: b.items.length, ct: weigh(b.items).ct, h: [meanOf(b.items.map((i) => i.height))] })).map((b) => (
            <LotCard waiting key={b.id} kind="packet" title={<PeCode no={b.box_no} />} stats={listStats(b.items)} chips={[`${b.items.length} block${b.items.length === 1 ? '' : 's'}`, boxTitle({ box_no: '', role: 'laser' })]}
              refNo={`${b.name ? `${b.name} · ` : ''}scan the packet label to issue`}
              onClick={can('laser.issue') ? () => { setPre(null); setTab('issue'); } : undefined} action={can('laser.issue') ? 'Issue →' : undefined} />))}</LotList>
        </section>)}
      {tab === 'pending' && !op && <HoldList now={now} laser={laser} issuedIds={issuedIds} box1 onPick={can('laser.issue') ? (id) => { setPre(id); setTab('issue'); } : undefined} pieces={can('laser.issue')} />}
      {tab === 'pending' && !op && waiting.length > 0 && (
        <section aria-label="Waiting for laser">
          <LotBanner on="wait" title="Waiting for laser, not in a box" count={waiting.length} />
          <LotList cols>{findIn(find, waiting, chocFind).map(chocRow)}</LotList>
        </section>)}
      {tab === 'pending' && !op && older.length > 0 && (
        // no long list (owner 09-12-2026): only recently ended cycles are listed; older chocolates are issued by scanning their QR label or searching
        <section aria-label="Older chocolates" className="surface flex items-center justify-between gap-3 rounded-2xl p-4">
          <p className="text-sm text-slate-600"><b className="text-slate-900">{older.length} older or boxed chocolate{older.length === 1 ? '' : 's'}</b> not listed ({older.reduce((t, c) => t + Number(c[3] ?? 0), 0).toFixed(2)} ct).
            <span className="block">Scan the QR label, or search by no., carat or size.</span></p>
          {can('laser.issue') && <Button kind="secondary" onClick={() => { setPre(null); setTab('issue'); }}>Scan to issue</Button>}
        </section>)}
      {tab === 'pending' && <OneChallan type="laser" items={laser.pending.map((j) => { const left = j.inputs.filter((i) => i.status === 'pending');
        return { id: j.id, no: j.job_no, party: `${j.to}${j.outside ? ' (outside)' : ''}`, title: <LotTitle lot={laserLot(j)} />,
          sub: `${j.processes?.length ? j.processes.join(' + ') : OP[j.operation]} · ${piecesText(left)} · ${j.job_no}` }; })} />}
      {/* the laser operator stays in the laser workspace (owner 20-12-2026): no Boxes */}
      {tab === 'pending' && mayBoxes(person, boot) && <Button kind="secondary" full href="/boxes">Boxes</Button>}
      {tab === 'pending' && !op && can('transfer.dept') && <Button kind="secondary" full onClick={() => setTab('transfer')}>Dept transfer</Button>}
      {tab === 'machines' && <Button kind="secondary" full href="/load">Waiting times and machine load</Button>}
      {tab === 'machines' && <Machines laser={laser} open={can('laser.receive') || can('laser.supervise') ? setJobId : undefined} waiting={(id) => !!handWait(id)} load={(j) => (mayLoad(laser, j, !!handWait(j.id)) ? () => setSheet(j.id) : undefined)} />}
      {tab === 'register' && <Register />}
      {tab === 'history' && <IssueHistory only="laser" />}
      {tab === 'loss' && <LossReport />}
      {onSheet && <MachineSheet job={onSheet} laser={laser} close={() => setSheet(null)} />}
    </Page>
  );
}

export default function LaserPage() { return <Suspense fallback={<Loading text="Loading laser…" />}><LaserInner /></Suspense>; }
