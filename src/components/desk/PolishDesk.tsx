'use client';
// Polish desk (owner 08-12-2026): the polish person's home — what is at polish now, to enter and send to the Lab Office (0159).
// Lots to accept and lots turned back are above it (Incoming, src/app/page.tsx). Admin and Shift Incharge see what waits for polish too.
import { LotList } from '@/components/LotCard';
import PolishCard from '@/components/polish/PolishCard';
import { BatchCard } from '@/components/StockCards';
import { Button, Empty, Loading, Section, Stat } from '@/components/ui';
import { hoursSince, useFloor } from '@/lib/floor';
import { useHandovers } from '@/lib/handover';
import { useLaser } from '@/lib/laser';
import { labPart, piecesAtLaser, usePolish, waitingForPolish } from '@/lib/polish';
import { useSession } from '@/lib/session';

const LATE_HOURS = 24;

export default function PolishDesk({ now, part }: { now: number; /** which Today tab asks (page.tsx) */ part: 'active' | 'summary' }) {
  const { floor } = useFloor(); const { board, loaded } = usePolish(); const { laser } = useLaser(); const { can, person } = useSession();
  const { waiting: handWait } = useHandovers(); const op = person?.role === 'polish';   // the polish operator: no waiting list (owner 09-12-2026)
  if (!floor || !loaded) return <Loading text="Loading polish…" hint="First time needs internet" />;
  const away = piecesAtLaser(laser);
  const waiting = waitingForPolish((floor.batches ?? []).map((b) => labPart(b, away)), [...(board?.open ?? []), ...(board?.recent ?? [])]).sort((a, b) => String(a.last_cycle?.end_at).localeCompare(String(b.last_cycle?.end_at)));
  const open = [...(board?.open ?? [])].sort((a, b) => a.issued_at.localeCompare(b.issued_at));   // everyone at polish sees the same list (22-12-2026)
  const late = open.filter((j) => (hoursSince(j.issued_at, now) ?? 0) > LATE_HOURS);
  const pcs = open.reduce((n, j) => n + j.pieces.filter((p) => !p.held).length, 0);
  return (
    <>
      {part === 'summary' && <div className={`grid gap-2 ${op ? 'grid-cols-2' : 'grid-cols-3'}`}>
        {!op && <Stat icon="batches" label="Waiting" value={waiting.length} tone={waiting.length ? 'amber' : undefined} sub="batches" />}
        <Stat icon="polish" label="At polish" value={open.length} sub={`${pcs} pcs`} />
        <Stat icon="overdue" label="Late" value={late.length} tone={late.length ? 'red' : 'green'} sub={`> ${LATE_HOURS} h`} />
      </div>}
      {part === 'active' && <>
      <div className={`grid gap-2 ${op ? '' : 'grid-cols-2'}`}>
        {!op && can('polish.work') && <Button big full href="/polish?issue">Issue to polish</Button>}
        {can('stock.view') && <Button big full kind="secondary" href="/scan">Scan a piece</Button>}
      </div>

      {!op && <Section title={`Waiting for polish (${waiting.length})`}>
        {waiting.length === 0 ? <Empty>Nothing waiting for polish.</Empty> : (
          <LotList>{waiting.map((b) => <BatchCard key={b.id} b={b} now={now} href={can('polish.work') ? `/polish?batch=${b.id}` : undefined} action={can('polish.work') ? 'Issue →' : undefined} />)}</LotList>)}
      </Section>}

      <Section title={`At polish (${open.length})`}>
        {open.length === 0 ? <Empty>Nothing at polish.</Empty> : (
          <LotList>{open.map((j) => <PolishCard key={j.id} j={j} now={now} limit={LATE_HOURS} hand={handWait(j.id)} href={`/polish?job=${j.id}`}
            foot={op && !handWait(j.id) && !j.pending && <div className="px-4 pb-3"><Button full href={`/polish?job=${j.id}`}>Enter work & send to Lab</Button></div>} />)}</LotList>)}
      </Section>
      </>}
    </>
  );
}
