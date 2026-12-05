'use client';
// Batches (owner 03-12-2026): batches are made here, without a machine. A machine runs one batch at a time;
// when a cycle ends the machine is freed and the batch waits here for its next cycle on any cleaned machine.
// At its first start the batch gets the machine code in its number (P00337 → PE20/P00337) and keeps it.
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import GrowingBatches, { LayoutDots } from '@/components/floor/GrowingBatches';
import LoadBatch from '@/components/floor/LoadBatch';
import { Button, Empty, List, Page, Pill, Row, Section } from '@/components/ui';
import { type Batch, useFloor } from '@/lib/floor';
import { useSession } from '@/lib/session';

function note(b: Batch): { text: string; tone: 'violet' | 'amber' | 'blue' } {
  const st = b.last_cycle?.chocolate?.status;
  if (!b.cycles_done) return { text: 'New', tone: 'violet' };
  if (st && st !== 'available') return { text: `Chocolate ${st.replace('_', ' ')}`, tone: 'amber' };
  if (b.last_cycle?.output === 'pieces') return { text: `Cycle ${b.cycles_done + 1} · pieces`, tone: 'blue' };
  return { text: `Cycle ${b.cycles_done + 1} next`, tone: 'blue' };
}

function BatchesInner() {
  const { floor, pieces, cached } = useFloor(); const { can } = useSession();
  const params = useSearchParams(); const router = useRouter();
  const [making, setMaking] = useState(params.get('make') === '1');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  useEffect(() => { setMaking(params.get('make') === '1'); }, [params]);
  if (!floor) return <p className="p-6 text-slate-500">Loading batches… (first time needs internet)</p>;
  const stop = () => { setMaking(false); router.replace('/batches'); window.scrollTo(0, 0); };

  if (making) return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-6 pt-4">
      <div className="mb-3 flex items-center gap-3">
        <button onClick={stop} aria-label="Back" className="-ml-2 flex h-11 w-11 items-center justify-center rounded-full text-xl text-slate-600 hover:bg-slate-100">←</button>
        <p className="text-sm text-slate-500">Batch number is given now; the machine code is added when it first starts.</p>
      </div>
      <LoadBatch floor={floor} pieces={pieces} done={stop} />
    </main>);

  const waiting = floor.batches ?? [];
  const growing = floor.machines.filter((m) => m.state === 'operational' && m.batch);
  const fresh = waiting.filter((b) => !b.cycles_done), between = waiting.filter((b) => b.cycles_done);
  const free = floor.machines.filter((m) => m.state === 'available' && !m.batch).length;
  const row = (b: Batch) => {
    const n = note(b);
    return <Row key={b.id} href={`/batch?id=${b.id}`} ariaLabel={`Batch ${b.batch_no ?? 'new'}`}
      lead={<div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-slate-100"><LayoutDots cells={b.cells ?? []} /></div>}
      title={b.batch_no ?? 'New batch (number on sync)'}
      sub={[`${b.total_pieces} pcs`, `${Number(b.total_weight ?? 0).toFixed(2)} ct`, b.last_cycle?.machine && `last on ${b.last_cycle.machine}`, b.held_by && `still on ${b.held_by}`].filter(Boolean).join(' · ')}
      right={<Pill tone={n.tone}>{n.text}</Pill>} />;
  };
  return (
    <Page title="Batches" sub={`${waiting.length} waiting · ${growing.length} growing${free ? ` · ${free} machine${free > 1 ? 's' : ''} free` : ''}${cached ? ' · saved copy (offline)' : ''}`} wide>
      {can('floor.load_batch') && <Button big full onClick={() => { setMaking(true); window.scrollTo(0, 0); }}>Make a batch</Button>}
      <Section title={`New · waiting for a machine (${fresh.length})`}>
        {fresh.length ? <List>{fresh.map(row)}</List> : <Empty>No new batch. Make one, then start it on a cleaned machine.</Empty>}
      </Section>
      {between.length > 0 && <Section title={`Waiting for next cycle (${between.length})`}><List>{between.map(row)}</List></Section>}
      {growing.length > 0 ? <GrowingBatches machines={growing} now={now} /> : <Section title="Growing now (0)"><Empty>No batch growing.</Empty></Section>}
    </Page>);
}
export default function BatchesPage() { return <Suspense fallback={<p className="p-6 text-slate-500">Loading…</p>}><BatchesInner /></Suspense>; }
