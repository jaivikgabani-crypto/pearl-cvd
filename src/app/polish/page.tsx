'use client';
// Polish (owner 05-12-2026), like the laser: what waits for polish, Issue (batch pieces or seeds / blocks from stock, side per job and per piece),
// what is at polish now (receive), and what came back in the last 7 days. In-house only.
import OneChallan from '@/components/OneChallan';
import ProcessSwitch from '@/components/ProcessSwitch';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import PolishIssue from '@/components/polish/Issue';
import PolishReceive from '@/components/polish/Receive';
import { Button, Empty, List, MachineBadge, Page, Row, RunBadge } from '@/components/ui';
import { batchName, fmtHours, hoursSince, useFloor } from '@/lib/floor';
import { needsSeparating, usePolish, waitingForPolish } from '@/lib/polish';
import { useSession } from '@/lib/session';

const LATE_HOURS = 24;
const ago = (h: number) => (h < 48 ? `${Math.max(1, Math.round(h))} h ago` : `${Math.round(h / 24)} days ago`);
const when = (s: string) => new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

function PolishInner() {
  const { floor, pieces, fresh } = useFloor(); const { board, loaded, error } = usePolish(); const { can, online, person } = useSession();
  const op = person?.role === 'polish';   // polish operator: no waiting list (owner 09-12-2026)
  const sp = useSearchParams(); const router = useRouter();
  const [issue, setIssue] = useState<string | null | false>(sp.get('batch') ?? (sp.get('issue') !== null ? null : false));
  const [jobId, setJobId] = useState<string | null>(sp.get('job'));
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  if (!floor || !loaded) return <p className="p-6 text-slate-600">Loading polish… (first time needs internet)</p>;
  const waiting = waitingForPolish(floor.batches ?? []).sort((a, b) => String(b.last_cycle?.end_at).localeCompare(String(a.last_cycle?.end_at)));
  const sep = (floor.batches ?? []).filter(needsSeparating);
  const open = board?.open ?? []; const recent = board?.recent ?? [];
  const leave = () => { setIssue(false); setJobId(null); if (sp.toString()) router.replace('/polish'); };

  // "Send to polish" on a batch page also works for a batch polished before (a second polish)
  const pre = issue ? (floor.batches ?? []).find((b) => b.id === issue && b.cells.length > 0 && b.route?.at !== 'polish' && b.route?.at !== 'laser'
    && b.last_cycle?.output === 'pieces') : null;
  const choices = pre && !waiting.some((b) => b.id === pre.id) ? [pre, ...waiting] : waiting;
  if (issue && !pre && !fresh) return <p className="p-6 text-slate-500">Loading the batch…</p>;
  if (issue !== false) return <Page title="Issue to polish" action={<Button kind="ghost" onClick={leave}>Close</Button>}>
    <PolishIssue key={issue ?? 'new'} waiting={choices} pieces={pieces} preselect={issue} done={leave} /></Page>;
  const job = open.find((j) => j.id === jobId);
  if (job) return <Page title={`Receive ${job.job_no ?? 'from polish'}`} action={<span className="flex gap-2"><Button kind="secondary" href={`/challan?type=polish&ids=${job.id}&back=/polish`}>Challan</Button><Button kind="ghost" onClick={leave}>Close</Button></span>}>
    <PolishReceive job={job} batch={(floor.batches ?? []).find((b) => b.id === job.batch_id) ?? null} done={leave} /></Page>;

  const late = open.filter((j) => (hoursSince(j.issued_at, now) ?? 0) > LATE_HOURS).length;
  return (
    <Page title="Polish" sub={`${open.length} job${open.length === 1 ? '' : 's'} at polish${late ? ` · ${late} late` : ''}`}
      action={can('polish.work') ? <Button onClick={() => setIssue(null)}>Issue</Button> : undefined}>
      <ProcessSwitch on="polish" />
      {!online && !board?.open.length && <p className="text-sm text-amber-700">Offline: showing the last saved list.</p>}
      {online && error && <p className="text-sm font-medium text-red-600" role="alert">
        Could not read the polish list from the server{error === 'NOT_ALLOWED' ? ': sign in with your PIN while online, then open Polish again' : ` (${error})`}. The list below may be out of date.</p>}
      {!op && waiting.length > 0 && (
        <section aria-label="Waiting for polish">
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">Waiting for polish ({waiting.length})</h2>
          <List>{waiting.map((b) => (
            <Row key={b.id} onClick={can('polish.work') ? () => setIssue(b.id) : undefined} tone="amber" title={<><MachineBadge m={b.last_cycle?.machine} /> {batchName(b, 'Batch')} · {b.cells.length} pcs <RunBadge run={b.last_cycle?.run_no} machine={b.last_cycle?.machine} /></>}
              sub={`After cycle ${b.cycles_done} · separated${b.last_cycle?.end_at ? ` · ended ${ago(hoursSince(b.last_cycle.end_at, now) ?? 0)}` : ''}`}
              right={can('polish.work') ? <span className="font-semibold text-sky-700">Issue →</span> : undefined} />))}</List>
        </section>)}
      {sep.length > 0 && (
        <section aria-label="Separate first">
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">Separate at the laser first ({sep.length})</h2>
          <List>{sep.map((b) => (
            <Row key={b.id} href={can('laser.issue') && b.last_cycle?.chocolate?.id ? `/laser?issue=${b.last_cycle.chocolate.id}` : `/batch?id=${b.id}`} tone="violet"
              title={<><MachineBadge m={b.last_cycle?.machine} /> {batchName(b, 'Batch')} · {b.last_cycle?.chocolate?.chocolate_no ?? 'chocolate'} <RunBadge run={b.last_cycle?.run_no} machine={b.last_cycle?.machine} /></>}
              sub={`After cycle ${b.cycles_done} · back from the laser as one chocolate, not separated: polish needs separate pieces`}
              right={can('laser.issue') ? <span className="font-semibold text-sky-700">To laser →</span> : undefined} />))}</List>
        </section>)}
      <section aria-label="At polish">
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">At polish ({open.length})</h2>
        {open.length === 0 ? <Empty>Nothing at polish.</Empty> : (
          <List>{[...open].sort((a, b) => a.issued_at.localeCompare(b.issued_at)).map((j) => {
            const age = hoursSince(j.issued_at, now) ?? 0; const isLate = age > LATE_HOURS;
            return <Row key={j.id} onClick={can('polish.work') ? () => setJobId(j.id) : undefined} tone={isLate ? 'red' : 'blue'}
              title={`${j.job_no ?? 'New job (no. on sync)'} · ${j.batch_no ?? 'stock'} · ${j.pieces.length} pc${j.pieces.length === 1 ? '' : 's'}`}
              sub={`${j.sides_text} · ${j.to ?? '—'}`}
              right={<span className={isLate ? 'font-semibold text-red-700' : ''}>{fmtHours(age)}</span>} />;
          })}</List>)}
      </section>
      <OneChallan type="polish" items={open.map((j) => ({ id: j.id, no: j.job_no, party: j.to ?? '—', sub: `${j.batch_no ?? 'stock'} · ${j.pieces.length} pcs` }))} />
      {recent.length > 0 && (
        <section aria-label="Back from polish">
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">Back from polish · last 7 days</h2>
          <List>{recent.map((j) => {
            const held = j.pieces.filter((x) => x.held).length;
            return <Row key={j.id} chevron={false} tone="green" title={`${j.job_no ?? 'Job'} · ${j.batch_no ?? 'stock'}`}
              sub={`${j.pieces.length - held} pcs${held ? ` · ${held} held` : ''} · ${j.sides_text} · back ${j.received_at ? when(j.received_at) : ''}`} />;
          })}</List>
        </section>)}
    </Page>);
}

export default function PolishPage() { return <Suspense fallback={<p className="p-6 text-slate-500">Loading polish…</p>}><PolishInner /></Suspense>; }
