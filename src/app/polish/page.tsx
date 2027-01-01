'use client';
// Polish (owner 05-12-2026), like the laser: what waits for polish, Issue (batch pieces or seeds / blocks from stock, side per job and per piece),
// what is at polish now, and what came back in the last 7 days. In-house only. Only the polish operator enters the work (0159); a job opens read-only for everybody else.
import { LotBanner, LotList } from '@/components/LotCard';
import PolishCard from '@/components/polish/PolishCard';
import { BatchCard } from '@/components/StockCards';
import Find from '@/components/Find';
import { batchFind, findIn, polishFind } from '@/lib/search';
import LotTitle, { polishLot } from '@/components/LotTitle';
import OneChallan from '@/components/OneChallan';
import Incoming from '@/components/Incoming';
import IssueHistory from '@/components/IssueHistory';
import ProcessSwitch from '@/components/ProcessSwitch';
import StationScan from '@/components/StationScan';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import PolishIssue from '@/components/polish/Issue';
import PolishReceive from '@/components/polish/Receive';
import SentLot, { type Sent } from '@/components/SentLot';
import AcidBoil from '@/components/polish/AcidBoil';
import OwnerEfficiency from '@/components/OwnerEfficiency';
import { DEPT_KINDS, ofKinds, useHandovers } from '@/lib/handover';
import { Button, Empty, Loading, Page } from '@/components/ui';
import { hoursSince, useFloor } from '@/lib/floor';
import { useLaser } from '@/lib/laser';
import { labPart, needsSeparating, piecesAtLaser, usePolish, waitingForPolish } from '@/lib/polish';
import { useSession } from '@/lib/session';
import { isOwner, mayAct, stationOf } from '@/lib/desk';
import { supabase } from '@/lib/supabase';

const LATE_HOURS = 24;


function PolishInner() {
  const { floor, pieces, fresh } = useFloor(); const { board, loaded, error } = usePolish(); const { laser, fresh: laserFresh } = useLaser(); const { can: canP, online, person, boot } = useSession();
  const can = (k: string) => mayAct(person?.role, isOwner(person, boot), k) && canP(k); const { waiting: handWait } = useHandovers();
  const op = person?.role === 'polish';   // polish operator: no waiting list (owner 09-12-2026), and no Issue (0159)
  const mayIssue = !op && can('polish.work');
  const sp = useSearchParams(); const router = useRouter();
  const [issue, setIssue] = useState<string | null | false>(sp.get('batch') ?? (sp.get('issue') !== null || sp.get('packet') ? null : false)); const packet = sp.get('packet');
  const [jobId, setJobId] = useState<string | null>(sp.get('job')); const [hand, setHand] = useState<string | null>(null); const [scan, setScan] = useState<string | undefined>(); const [sent, setSent] = useState<Sent | null>(null);
  const [find, setFind] = useState('');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  // machine and run of each polish job's batch (owner 10-12-2026): its cycle before polish, read from cycles (old batches are not on the floor)
  type MR = { machine: string | null; run: string | null };
  const [mr, setMr] = useState<Record<string, MR>>({});
  const jobBatches = [...new Set([...(board?.open ?? []), ...(board?.recent ?? [])].map((j) => j.batch_id).filter(Boolean) as string[])].sort().join(',');
  useEffect(() => {
    const ids = jobBatches ? jobBatches.split(',') : []; if (!ids.length || !online) return;
    void supabase().from('cycles').select('batch_id, cycle_no, run_no, kodllin_job_no, machine:machines(code)').in('batch_id', ids).is('deleted_at', null)
      .then(({ data }) => {
        if (!data) return; const out: Record<string, MR & { no: number }> = {};
        for (const c of data) { const k = c.batch_id as string; if (out[k] && out[k].no > c.cycle_no) continue;
          out[k] = { no: c.cycle_no, machine: (c.machine as unknown as { code: string } | null)?.code ?? null, run: (c.run_no ?? c.kodllin_job_no) as string | null }; }
        setMr(out);
      });
  }, [jobBatches, online]);
  if (!floor || !loaded) return <Loading text="Loading polish…" hint="First time needs internet" />;
  const open = board?.open ?? []; const recent = board?.recent ?? [];
  // a batch of which some pieces are at the laser: only those are left out. Until the laser board is read, nothing is added by itself
  const away = piecesAtLaser(laser); const batches = (floor.batches ?? []).map((b) => labPart(b, away));
  const ready = fresh && (laserFresh || !(floor.batches ?? []).some((b) => b.route?.at === 'laser' && b.last_cycle?.output === 'pieces'));
  const waiting = waitingForPolish(batches, [...open, ...recent]).sort((a, b) => String(b.last_cycle?.end_at).localeCompare(String(a.last_cycle?.end_at)));
  const sep = (floor.batches ?? []).filter(needsSeparating);
  const jobMR = (id: string | null): MR => { if (!id) return { machine: null, run: null }; if (mr[id]) return mr[id];
    const lc = (floor.batches ?? []).find((b) => b.id === id)?.last_cycle; return { machine: lc?.machine ?? null, run: lc?.run_no ?? null }; };
  const leave = () => { setIssue(false); setJobId(null); setScan(undefined); if (sp.toString()) router.replace('/polish'); };

  // "Send to polish" on a batch page also works for a batch polished before (a second polish)
  const pre = issue ? batches.find((b) => b.id === issue && (b.cells ?? []).length > 0 && b.route?.at !== 'polish' && b.route?.at !== 'laser'
    && b.last_cycle?.output === 'pieces') : null;
  const again = batches.filter((b) => (b.cells ?? []).length > 0 && !waiting.some((w) => w.id === b.id) && (b.route?.at ?? 'lab') === 'lab' && b.last_cycle?.output === 'pieces' && !b.last_cycle?.is_final && !!b.route?.steps.some((s) => s.dept === 'polish' && s.back_at));
  const choices = pre && !waiting.some((b) => b.id === pre.id) ? [pre, ...waiting] : waiting;
  if (issue && mayIssue && !pre && !ready) return <Loading text="Loading the batch…" />;
  if (issue !== false && mayIssue) return <Page title="Issue to polish" action={<Button kind="ghost" onClick={leave}>Close</Button>}>
    <PolishIssue key={issue ?? packet ?? 'new'} scan={scan} waiting={choices} polished={again} pieces={pieces} preselect={issue} packet={packet} ready={ready} out={open} done={leave} /></Page>;
  if (sent) return <SentLot s={sent} where="polish" next={open.some((j) => j.id === jobId) ? () => setSent(null) : undefined} done={() => { setSent(null); leave(); }} />;
  const job = [...open, ...recent].find((j) => j.id === jobId); const enter = op && job?.status === 'issued' && !handWait(job.id);
  if (job) return <Page title={<LotTitle lot={polishLot(job, jobMR(job.batch_id))} />} sub={`${enter ? 'Enter work & send to Lab' : 'Polish job'}${job.job_no ? ` · ${job.job_no}` : ''}`} action={<span className="flex gap-2"><Button kind="secondary" href={`/challan?type=polish&ids=${job.id}&back=/polish`}>Challan</Button><Button kind="ghost" onClick={leave}>Close</Button></span>}>
    <PolishReceive job={job} done={leave} onSent={(s) => { setSent(s); window.scrollTo({ top: 0 }); }} /></Page>;

  const late = open.filter((j) => (hoursSince(j.issued_at, now) ?? 0) > LATE_HOURS).length;
  return (
    <Page wide title="Polish" sub={`${open.length} job${open.length === 1 ? '' : 's'} at polish${late ? ` · ${late} late` : ''}`}
      action={mayIssue ? <Button onClick={() => setIssue(null)}>Issue</Button> : undefined}>
      <ProcessSwitch on="polish" />
      <StationScan dept="polish" kinds={(h) => ofKinds([h], DEPT_KINDS.polish).length > 0} onHand={setHand} onJob={setJobId} onIssue={mayIssue ? (raw) => { setScan(raw); setIssue(null); } : undefined}
        jobs={open.map((j) => ({ id: j.id, no: j.job_no, pieces: j.pieces.flatMap((p) => (p.no ? [{ id: p.piece_id ?? p.no, no: p.no, type: p.type, code: p.code, machine: jobMR(j.batch_id).machine, run: jobMR(j.batch_id).run }] : [])) }))} />
      <Incoming compact noScan focus={hand} kinds={DEPT_KINDS.polish} />
      {!online && !board?.open.length && <p className="text-sm text-amber-700">Offline: showing the last saved list.</p>}
      {online && error && <p className="text-sm font-medium text-red-600" role="alert">
        Could not read the polish list from the server{error === 'NOT_ALLOWED' ? ': sign in with your PIN while online, then open Polish again' : ` (${error})`}. The list below may be out of date.</p>}
      <Find value={find} onChange={setFind} />
      {isOwner(person, boot) && <OwnerEfficiency station="polish" />}
      {/* active jobs first (owner 20-12-2026): acid boil and At polish on top, the lists still to issue come after */}
      <AcidBoil jobs={board?.acid_pending ?? []} known={recent} now={now} />
      <section aria-label="At polish">
        <LotBanner on="work" title="At polish" count={open.length} note={open.some((j) => handWait(j.id)) ? 'Issued. A dashed card is not accepted with a PIN yet.' : 'Issued, being worked on.'} />
        {open.length === 0 ? <Empty>Nothing at polish.</Empty> : (
          <LotList cols>{findIn(find, [...open].sort((a, b) => a.issued_at.localeCompare(b.issued_at)), (j) => polishFind(j, jobMR(j.batch_id))).map((j) => <PolishCard key={j.id} j={j} at={jobMR(j.batch_id)} now={now} limit={LATE_HOURS} hand={handWait(j.id)} on={board?.extra?.[j.id]?.ghanti} onClick={() => setJobId(j.id)}
            foot={op && !handWait(j.id) && !j.pending && <div className="px-4 pb-3"><Button full onClick={() => setJobId(j.id)}>Enter work & send to Lab</Button></div>} />)}</LotList>)}
      </section>
      {!op && waiting.length > 0 && (
        <section aria-label="Waiting for polish">
          <LotBanner on="wait" title="Waiting for polish" count={waiting.length} note="In the lab, not issued to polish yet." />
          <LotList cols>{findIn(find, waiting, (b) => batchFind(b)).map((b) => <BatchCard key={b.id} b={b} now={now} onClick={mayIssue ? () => setIssue(b.id) : undefined} action={mayIssue ? 'Issue →' : undefined} />)}</LotList>
        </section>)}
      {sep.length > 0 && (
        <section aria-label="Separate first">
          <LotBanner on="wait" title="Separate at the laser first" count={sep.length} />
          <LotList cols>{findIn(find, sep, (b) => batchFind(b)).map((b) => <BatchCard key={b.id} b={b} now={now} whole action={can('laser.issue') ? 'To laser →' : undefined}
            href={can('laser.issue') && b.last_cycle?.chocolate?.id ? `/laser?issue=${b.last_cycle.chocolate.id}` : stationOf(person, boot) ? undefined : `/batch?id=${b.id}`}
            note={`${b.batch_no ?? 'Batch'} · back from the laser as one chocolate, not separated: polish needs separate pieces`} />)}</LotList>
        </section>)}
      <Button kind="secondary" full href="/load">Waiting times and ghanti load</Button>
      <OneChallan type="polish" items={open.map((j) => ({ id: j.id, no: j.job_no, party: j.to ?? '—', title: <LotTitle lot={polishLot(j, jobMR(j.batch_id))} />, sub: `${j.job_no} · ${j.pieces.length} pcs` }))} />
      {recent.length > 0 && (
        <section aria-label="Back from polish">
          <h2 className="mb-2 text-[15px] font-semibold text-slate-700">Back from polish · last 7 days</h2>
          <LotList cols>{findIn(find, recent, (j) => polishFind(j, jobMR(j.batch_id))).map((j) => <PolishCard key={j.id} j={j} at={jobMR(j.batch_id)} now={now} onClick={() => setJobId(j.id)} />)}</LotList>
        </section>)}
      <IssueHistory only="polish" title="Issue and receive history" />
    </Page>);
}

export default function PolishPage() { return <Suspense fallback={<Loading text="Loading polish…" />}><PolishInner /></Suspense>; }
