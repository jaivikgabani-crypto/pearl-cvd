'use client';
// Polish desk (owner 08-12-2026): the polish person's home — what is at polish now, to enter and send to the Lab Office (0159).
// Lots to accept and lots turned back are above it (Incoming, src/app/page.tsx). Admin and Shift Incharge see what waits for polish too.
import { PeCode } from '@/components/PeCode';
import LotTitle, { polishLot } from '@/components/LotTitle';
import { Button, Empty, List, Loading, Row, Section, Stat } from '@/components/ui';
import { fmtHours, hoursSince, useFloor, batchHint, lastCycleNo } from '@/lib/floor';
import { useHandovers } from '@/lib/handover';
import { batchFacts, polishFacts } from '@/lib/lotFacts';
import { LAB } from '@/lib/route';
import { usePolish, waitingForPolish } from '@/lib/polish';
import { useSession } from '@/lib/session';

const LATE_HOURS = 24;
const ago = (h: number) => (h < 48 ? `${Math.max(1, Math.round(h))} h ago` : `${Math.round(h / 24)} days ago`);

export default function PolishDesk({ now }: { now: number }) {
  const { floor } = useFloor(); const { board, loaded } = usePolish(); const { can, person } = useSession();
  const { waiting: handWait } = useHandovers(); const op = person?.role === 'polish';   // the polish operator: no waiting list (owner 09-12-2026)
  if (!floor || !loaded) return <Loading text="Loading polish…" hint="First time needs internet" />;
  const waiting = waitingForPolish(floor.batches ?? []).sort((a, b) => String(a.last_cycle?.end_at).localeCompare(String(b.last_cycle?.end_at)));
  const open = [...(board?.open ?? [])].sort((a, b) => a.issued_at.localeCompare(b.issued_at));   // everyone at polish sees the same list (22-12-2026)
  const late = open.filter((j) => (hoursSince(j.issued_at, now) ?? 0) > LATE_HOURS);
  const pcs = open.reduce((n, j) => n + j.pieces.filter((p) => !p.held).length, 0);
  return (
    <>
      <div className={`grid gap-2 ${op ? 'grid-cols-2' : 'grid-cols-3'}`}>
        {!op && <Stat label="Waiting" value={waiting.length} tone={waiting.length ? 'amber' : undefined} sub="batches" />}
        <Stat label="At polish" value={open.length} sub={`${pcs} pcs`} />
        <Stat label="Late" value={late.length} tone={late.length ? 'red' : 'green'} sub={`> ${LATE_HOURS} h`} />
      </div>
      <div className={`grid gap-2 ${op ? '' : 'grid-cols-2'}`}>
        {!op && can('polish.work') && <Button big full href="/polish?issue">Issue to polish</Button>}
        {can('stock.view') && <Button big full kind="secondary" href="/scan">Scan a piece</Button>}
      </div>

      {!op && <Section title={`Waiting for polish (${waiting.length})`}>
        {waiting.length === 0 ? <Empty>Nothing waiting for polish.</Empty> : (
          <List>{waiting.map((b) => (
            <Row wrap key={b.id} href={can('polish.work') ? `/polish?batch=${b.id}` : undefined} tone="amber" title={<PeCode no={b.batch_no ?? 'Batch'} hint={batchHint(b)} now />}
              sub={`${batchFacts(b, LAB)} · after cycle ${lastCycleNo(b)}${b.last_cycle?.end_at ? ` · ended ${ago(hoursSince(b.last_cycle.end_at, now) ?? 0)}` : ''}`}
              right={can('polish.work') ? <span className="font-semibold text-sky-700">Issue →</span> : undefined} />))}</List>)}
      </Section>}

      <Section title={`At polish (${open.length})`}>
        {open.length === 0 ? <Empty>Nothing at polish.</Empty> : (
          <List>{open.map((j) => {
            const age = hoursSince(j.issued_at, now) ?? 0; const hand = handWait(j.id);
            return <Row wrap key={j.id} href={`/polish?job=${j.id}`} tone={age > LATE_HOURS ? 'red' : 'blue'}
              // what is in the job is the title (owner 23-12-2026); job no. only in the sub line
              title={<LotTitle lot={polishLot(j)} />}
              sub={<>{polishFacts(j)}<span className="block">{`${j.sides_text} · ${j.to ?? '—'}${hand ? ` · waiting for ${hand.to ?? 'polish'} to accept` : ''}`}<span className="text-slate-500"> · {j.job_no ?? 'New job'}</span></span></>}
              right={<span className={age > LATE_HOURS ? 'font-semibold text-red-700' : ''}>{fmtHours(age)}</span>}
              foot={op && !hand && !j.pending && <div className="px-4 pb-3"><Button full href={`/polish?job=${j.id}`}>Enter work & send to Lab</Button></div>} />;
          })}</List>)}
      </Section>
    </>
  );
}
