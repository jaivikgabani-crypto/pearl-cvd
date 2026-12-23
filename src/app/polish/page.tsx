'use client';
// Polish (owner 05-12-2026), like the laser: what waits for polish, Issue (batch pieces or seeds / blocks from stock, side per job and per piece),
// what is at polish now, and what came back in the last 7 days. In-house only. Only the polish operator enters the work (0159); a job opens read-only for everybody else.
import { peShown } from '@/lib/peNames';
import { PeCode } from '@/components/PeCode';
import OneChallan from '@/components/OneChallan';
import Incoming from '@/components/Incoming';
import ProcessSwitch from '@/components/ProcessSwitch';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import PolishIssue from '@/components/polish/Issue';
import PolishReceive from '@/components/polish/Receive';
import AcidBoil from '@/components/polish/AcidBoil';
import OwnerEfficiency from '@/components/OwnerEfficiency';
import { DEPT_KINDS, useHandovers } from '@/lib/handover';
import { BatchNames, Button, Empty, List, Loading, Page, Row } from '@/components/ui';
import { fmtHours, hoursSince, useFloor, batchHint, lastCycleNo } from '@/lib/floor';
import { batchName, jobName } from '@/lib/batchName';
import { needsSeparating, usePolish, waitingForPolish } from '@/lib/polish';
import { useSession } from '@/lib/session';
import { isOwner, mayAct, stationOf } from '@/lib/desk';
import { supabase } from '@/lib/supabase';

const LATE_HOURS = 24;
const ago = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min ago` : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`);   // under an hour said "1 h ago"
const when = (s: string) => new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

function PolishInner() {
  const { floor, pieces, fresh } = useFloor(); const { board, loaded, error } = usePolish(); const { can: canP, online, person, boot } = useSession();
  const can = (k: string) => mayAct(person?.role, isOwner(person, boot), k) && canP(k); const { waiting: handWait } = useHandovers();
  const op = person?.role === 'polish';   // polish operator: no waiting list (owner 09-12-2026), and no Issue (0159)
  const mayIssue = !op && can('polish.work');
  const sp = useSearchParams(); const router = useRouter();
  const [issue, setIssue] = useState<string | null | false>(sp.get('batch') ?? (sp.get('issue') !== null ? null : false));
  const [jobId, setJobId] = useState<string | null>(sp.get('job'));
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
  const waiting = waitingForPolish(floor.batches ?? []).sort((a, b) => String(b.last_cycle?.end_at).localeCompare(String(a.last_cycle?.end_at)));
  const sep = (floor.batches ?? []).filter(needsSeparating);
  const jobMR = (id: string | null): MR => { if (!id) return { machine: null, run: null }; if (mr[id]) return mr[id];
    const lc = (floor.batches ?? []).find((b) => b.id === id)?.last_cycle; return { machine: lc?.machine ?? null, run: lc?.run_no ?? null }; };
  const open = board?.open ?? []; const recent = board?.recent ?? [];
  const leave = () => { setIssue(false); setJobId(null); if (sp.toString()) router.replace('/polish'); };

  // "Send to polish" on a batch page also works for a batch polished before (a second polish)
  const pre = issue ? (floor.batches ?? []).find((b) => b.id === issue && b.cells.length > 0 && b.route?.at !== 'polish' && b.route?.at !== 'laser'
    && b.last_cycle?.output === 'pieces') : null;
  const choices = pre && !waiting.some((b) => b.id === pre.id) ? [pre, ...waiting] : waiting;
  if (issue && mayIssue && !pre && !fresh) return <Loading text="Loading the batch…" />;
  if (issue !== false && mayIssue) return <Page title="Issue to polish" action={<Button kind="ghost" onClick={leave}>Close</Button>}>
    <PolishIssue key={issue ?? 'new'} waiting={choices} pieces={pieces} preselect={issue} done={leave} ghantis={board?.ghantis ?? []} /></Page>;
  const job = [...open, ...recent].find((j) => j.id === jobId); const enter = op && job?.status === 'issued' && !handWait(job.id);
  if (job) return <Page title={job.batch_no ? <PeCode no={job.batch_no} hint={{ kind: 'batch', ...jobMR(job.batch_id) }} serial={false} /> : <BatchNames names={job.names ?? []} fallback={job.job_no ?? 'Polish job'} />} sub={`${enter ? 'Enter work & send to Lab' : 'Polish job'}${job.job_no ? ` · ${job.job_no}` : ''}`} action={<span className="flex gap-2"><Button kind="secondary" href={`/challan?type=polish&ids=${job.id}&back=/polish`}>Challan</Button><Button kind="ghost" onClick={leave}>Close</Button></span>}>
    <PolishReceive job={job} batch={(floor.batches ?? []).find((b) => b.id === job.batch_id) ?? null} done={leave} /></Page>;

  const late = open.filter((j) => (hoursSince(j.issued_at, now) ?? 0) > LATE_HOURS).length;
  return (
    <Page title="Polish" sub={`${open.length} job${open.length === 1 ? '' : 's'} at polish${late ? ` · ${late} late` : ''}`}
      action={mayIssue ? <Button onClick={() => setIssue(null)}>Issue</Button> : undefined}>
      <ProcessSwitch on="polish" />
      <Incoming compact kinds={DEPT_KINDS.polish} />
      {!online && !board?.open.length && <p className="text-sm text-amber-700">Offline: showing the last saved list.</p>}
      {online && error && <p className="text-sm font-medium text-red-600" role="alert">
        Could not read the polish list from the server{error === 'NOT_ALLOWED' ? ': sign in with your PIN while online, then open Polish again' : ` (${error})`}. The list below may be out of date.</p>}
      {isOwner(person, boot) && <OwnerEfficiency station="polish" />}
      {/* active jobs first (owner 20-12-2026): acid boil and At polish on top, the lists still to issue come after */}
      <AcidBoil jobs={board?.acid_pending ?? []} />
      <section aria-label="At polish">
        <h2 className="mb-2 text-[15px] font-semibold text-slate-700">At polish ({open.length})</h2>
        {open.length === 0 ? <Empty>Nothing at polish.</Empty> : (
          <List>{[...open].sort((a, b) => a.issued_at.localeCompare(b.issued_at)).map((j) => {
            const age = hoursSince(j.issued_at, now) ?? 0; const isLate = age > LATE_HOURS;
            const at = jobMR(j.batch_id);
            return <Row reveal key={j.id} onClick={() => setJobId(j.id)} tone={isLate ? 'red' : 'blue'}
              title={j.batch_no ? <PeCode no={j.batch_no} hint={{ kind: 'batch', machine: at.machine, run: at.run }} serial={false} /> : <BatchNames names={j.names ?? []} fallback={j.job_no ?? 'New job (no. on sync)'} />}
              sub={`${at.machine || at.run || j.names?.length ? `${j.job_no ?? 'New job'} · ` : ''}${j.batch_no ?? 'stock'} · ${j.pieces.length} pc${j.pieces.length === 1 ? '' : 's'} · ${j.sides_text} · ${j.to ?? '—'}${handWait(j.id) ? ` · waiting for ${handWait(j.id)!.to ?? 'receiver'} to confirm` : ''}`}
              right={<span className={isLate ? 'font-semibold text-red-700' : ''}>{fmtHours(age)}</span>}
              foot={op && !handWait(j.id) && !j.pending && <div className="px-4 pb-3"><Button full onClick={() => setJobId(j.id)}>Enter work & send to Lab</Button></div>} />;
          })}</List>)}
      </section>
      {!op && waiting.length > 0 && (
        <section aria-label="Waiting for polish">
          <h2 className="mb-2 text-[15px] font-semibold text-slate-700">Waiting for polish ({waiting.length})</h2>
          <List>{waiting.map((b) => (
            <Row reveal key={b.id} onClick={mayIssue ? () => setIssue(b.id) : undefined} tone="amber" title={<PeCode no={b.batch_no ?? 'Batch'} hint={batchHint(b)} now serial={false} />}
              sub={`${b.batch_no ?? 'Batch'} · ${b.cells.length} pcs · after cycle ${lastCycleNo(b)} · separated${b.last_cycle?.end_at ? ` · ended ${ago(hoursSince(b.last_cycle.end_at, now) ?? 0)}` : ''}`}
              right={mayIssue ? <span className="font-semibold text-sky-700">Issue →</span> : undefined} />))}</List>
        </section>)}
      {sep.length > 0 && (
        <section aria-label="Separate first">
          <h2 className="mb-2 text-[15px] font-semibold text-slate-700">Separate at the laser first ({sep.length})</h2>
          <List>{sep.map((b) => (
            <Row reveal key={b.id} href={can('laser.issue') && b.last_cycle?.chocolate?.id ? `/laser?issue=${b.last_cycle.chocolate.id}` : stationOf(person, boot) ? undefined : `/batch?id=${b.id}`} tone="violet"
              title={<PeCode no={b.batch_no ?? 'Batch'} hint={batchHint(b)} now serial={false} />}
              sub={`${b.batch_no ?? 'Batch'} · ${b.last_cycle?.chocolate?.chocolate_no ? peShown(b.last_cycle.chocolate.chocolate_no, { ...batchHint(b), kind: undefined }).code : 'chocolate'} · after cycle ${lastCycleNo(b)} · back from the laser as one chocolate, not separated: polish needs separate pieces`}
              right={can('laser.issue') ? <span className="font-semibold text-sky-700">To laser →</span> : undefined} />))}</List>
        </section>)}
      <OneChallan type="polish" items={open.map((j) => ({ id: j.id, no: j.job_no, party: j.to ?? '—', sub: `${(() => { const at = jobMR(j.batch_id); return at.machine || at.run ? `${batchName(at.machine, at.run)} · ` : j.names?.length ? `${jobName(j.names)} · ` : ''; })()}${j.batch_no ?? 'stock'} · ${j.pieces.length} pcs` }))} />
      {recent.length > 0 && (
        <section aria-label="Back from polish">
          <h2 className="mb-2 text-[15px] font-semibold text-slate-700">Back from polish · last 7 days</h2>
          <List>{recent.map((j) => {
            const held = j.pieces.filter((x) => x.held).length; const at = jobMR(j.batch_id);
            return <Row reveal key={j.id} onClick={() => setJobId(j.id)} tone="green" title={j.batch_no ? <PeCode no={j.batch_no} hint={{ kind: 'batch', machine: at.machine, run: at.run }} serial={false} /> : <BatchNames names={j.names ?? []} fallback={j.job_no ?? 'Job'} />}
              sub={`${at.machine || at.run || j.names?.length ? `${j.job_no ?? 'Job'} · ` : ''}${j.batch_no ?? 'stock'} · ${j.pieces.length - held} pcs${held ? ` · ${held} held` : ''} · ${j.sides_text} · back ${j.received_at ? when(j.received_at) : ''}`} />;
          })}</List>
        </section>)}
    </Page>);
}

export default function PolishPage() { return <Suspense fallback={<Loading text="Loading polish…" />}><PolishInner /></Suspense>; }
