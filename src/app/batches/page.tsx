'use client';
// Batches = the Flow board (owner 05-12-2026): every batch in its stage of the loop (layout → ready → growing → ended → laser → polish →
// next cycle, and final), how long it has waited, and its one next step.
// Batches (owner 03-12-2026): batches are made here, without a machine. A machine runs one batch at a time;
// when a cycle ends the machine is freed and the batch waits here for its next cycle on any cleaned machine.
// At its first start the batch gets the machine code in its number (P00337 → PE20/P00337) and keeps it.
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { LayoutDots } from '@/components/floor/GrowingBatches';
import LoadBatch from '@/components/floor/LoadBatch';
import { Button, Empty, Page } from '@/components/ui';
import { hoursSince, useFloor } from '@/lib/floor';
import { type Card, flowCards, type Stage, STAGES, waitText } from '@/lib/flow';
import { useSession } from '@/lib/session';

const OLD_H = 30 * 24;

function BatchesInner() {
  const { floor, pieces, cached } = useFloor(); const { can } = useSession();
  const params = useSearchParams(); const router = useRouter();
  const [making, setMaking] = useState(params.get('make') === '1');
  const [q, setQ] = useState('');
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

  const all = flowCards(floor); const t = q.trim().toLowerCase();
  const cards = t ? all.filter((c) => `${c.title} ${c.sub} ${c.machine?.code ?? ''} ${c.batch.last_cycle?.chocolate?.chocolate_no ?? ''} ${c.batch.recipe ?? ''}`.toLowerCase().includes(t)) : all;
  const free = floor.machines.filter((m) => m.state === 'available' && !m.batch).length;
  // batches idle over 30 days (mostly never closed in Kodllin) go to one folded list so the live stages stay clean
  const old = (c: Card) => !c.running && (hoursSince(c.since, now) ?? 0) > OLD_H;
  const stale = cards.filter(old);
  const by = (k: Stage) => cards.filter((c) => c.stage === k && !old(c)).sort((x, y) => String(x.since ?? '').localeCompare(String(y.since ?? '')));
  const late = (c: Card) => { const st = STAGES.find((x) => x.k === c.stage)!; return (hoursSince(c.since, now) ?? 0) > st.lateH; };
  const card = (c: Card) => {
    const h = hoursSince(c.since, now); const isLate = late(c) && !old(c);
    return (
      <li key={c.id} className={`rounded-xl bg-white p-3 shadow-sm ring-1 ${isLate ? 'ring-red-300' : 'ring-slate-900/5'}`} aria-label={`${c.title} · ${STAGES.find((x) => x.k === c.stage)!.label}`}>
        <Link href={`/batch?id=${c.batch.id}`} className="flex items-start gap-2.5">
          <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-slate-100"><LayoutDots cells={c.batch.cells ?? []} /></div>
          <span className="min-w-0 flex-1"><b className="block break-all leading-tight">{c.title}</b>
            {h != null && <span className={`block text-xs tabular-nums ${isLate ? 'font-semibold text-red-700' : 'text-slate-500'}`}>{c.running ? `${Math.round(h)} h run` : `waiting ${waitText(h)}`}</span>}
            <span className="block text-xs text-slate-600">{c.sub}</span>
            {c.done.length > 0 && <span className="mt-1 flex flex-wrap gap-1">{c.done.map((d) => <span key={d} className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">✓ {d}</span>)}</span>}</span>
        </Link>
        {c.action && <Link href={c.action.href} className="mt-2 flex min-h-11 items-center justify-center rounded-lg bg-slate-900 px-3 text-sm font-semibold text-white active:bg-slate-700">{c.action.label}</Link>}
        {c.alt && <Link href={c.alt.href} className="mt-1 flex min-h-11 items-center justify-center text-sm font-medium text-slate-600 underline">{c.alt.label}</Link>}
      </li>);
  };
  const jump = (k: Stage) => document.getElementById(`stage-${k}`)?.scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'start' });
  const lateN = cards.filter((c) => late(c) && !old(c)).length;
  return (
    <Page title="Batches" sub={`${all.length} batches${lateN ? ` · ${lateN} waiting too long` : ''}${free ? ` · ${free} machine${free > 1 ? 's' : ''} free` : ''}${cached ? ' · saved copy (offline)' : ''}`} wide
      action={can('floor.load_batch') ? <Button onClick={() => { setMaking(true); window.scrollTo(0, 0); }}>Make a batch</Button> : undefined}>
      <input value={q} onChange={(e) => setQ(e.target.value)} type="search" aria-label="Search batches" placeholder="Search batch, machine, CH no., recipe"
        className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base lg:max-w-sm" />
      <nav aria-label="Stages" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1">
        {STAGES.map((st) => { const n = by(st.k).length; const l = by(st.k).filter(late).length;
          return <button key={st.k} onClick={() => jump(st.k)} className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-sm font-semibold ${n ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-900/10' : 'bg-slate-100 text-slate-400'}`}>
            {st.label}<span className={`rounded-full px-1.5 text-xs tabular-nums ${l ? 'bg-red-600 text-white' : n ? 'bg-slate-900 text-white' : 'bg-slate-200 text-slate-500'}`}>{n}</span></button>; })}
      </nav>
      <div className="flex flex-col gap-5 lg:-mx-4 lg:flex-row lg:gap-3 lg:overflow-x-auto lg:px-4 lg:pb-3">
        {STAGES.map((st) => { const list = by(st.k);
          return (
            <section key={st.k} id={`stage-${st.k}`} aria-label={st.label} className={`scroll-mt-20 lg:w-64 lg:shrink-0 lg:rounded-2xl lg:bg-slate-100/80 lg:p-2.5 ${list.length ? '' : 'hidden'}`}>
              <h2 className="mb-2 px-1"><span className="block text-sm font-semibold uppercase tracking-wide text-slate-600">{st.label} <span className="text-slate-400">{list.length}</span></span>
                <span className="block text-xs text-slate-400">{st.hint}</span></h2>
              <ul className="space-y-2">{list.map(card)}</ul>
            </section>);
        })}
      </div>
      {stale.length > 0 && <details className="rounded-2xl bg-slate-100/80 p-2.5">
        <summary className="flex min-h-11 cursor-pointer items-center px-1 text-sm font-semibold text-slate-600">Old, not closed · {stale.length} <span className="ml-2 font-normal text-slate-400">idle over 30 days: continue or close them</span></summary>
        <ul aria-label="Old, not closed" className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{stale.map(card)}</ul>
      </details>}
      {!cards.length && t && <Empty>No batch matches “{q}”.</Empty>}
      {!all.length && <Empty>No batch yet. Make one, then start it on a cleaned machine.</Empty>}
      <div className="grid grid-cols-2 gap-2"><Button kind="secondary" href="/final">Final · issue to owner</Button><Button kind="secondary" href="/hold">Hold pieces box</Button></div>
    </Page>);
}
export default function BatchesPage() { return <Suspense fallback={<p className="p-6 text-slate-500">Loading…</p>}><BatchesInner /></Suspense>; }
