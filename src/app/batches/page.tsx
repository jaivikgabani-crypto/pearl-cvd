'use client';
// Batches = the Flow board (owner 05-12-2026): every batch in its stage of the loop (layout → ready → growing → ended → laser → polish →
// next cycle, and final), how long it has waited, and its one next step.
// Batches (owner 03-12-2026): batches are made here, without a machine. A machine runs one batch at a time;
// when a cycle ends the machine is freed and the batch waits here for its next cycle on any cleaned machine.
// At its first start the batch gets the machine code in its number (P00337 → PE20/P00337) and keeps it.
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import LoadBatch from '@/components/floor/LoadBatch';
import { Button, Empty, Page } from '@/components/ui';
import { hoursSince, useFloor } from '@/lib/floor';
import { type Card, flowCards, type Stage, STAGES, waitText } from '@/lib/flow';
import { useSession } from '@/lib/session';

const OLD_H = 30 * 24; const SHOW = 5;
/** the next step in two or three words for the list button ("Send CH_1072 to laser →" → "To laser") */
const shortStep = (l: string) => {
  const t = l.replace(/\s*→$/, '');
  if (/^Send .* to laser/i.test(t) || /^Separate .* at laser/i.test(t)) return 'To laser';
  if (/^Send to polish/i.test(t)) return 'To polish';
  if (/^Receive/i.test(t)) return 'Receive';
  if (/^Start (cycle|on a machine)/i.test(t)) return 'Start';
  if (/^Final details/i.test(t)) return 'Final';
  if (/^Open machine/i.test(t)) return 'Open';
  return t;
};

function BatchesInner() {
  const { floor, pieces, cached } = useFloor(); const { can } = useSession();
  const params = useSearchParams(); const router = useRouter();
  const [making, setMaking] = useState(params.get('make') === '1');
  const [q, setQ] = useState(''); const [open, setOpen] = useState<Set<string>>(new Set()); const [only, setOnly] = useState<Stage | null>(null);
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
  const cards = t ? all.filter((c) => `${c.title} ${c.sub} ${c.machine?.code ?? ''} ${c.batch.last_cycle?.chocolate?.chocolate_no ?? ''} ${c.batch.recipe ?? ''} ${(c.batch.former_nos ?? []).map((f) => f.no).join(' ')}`.toLowerCase().includes(t)) : all;
  const free = floor.machines.filter((m) => m.state === 'available' && !m.batch).length;
  // batches idle over 30 days (mostly never closed in Kodllin) go to one folded list so the live stages stay clean
  const old = (c: Card) => !c.running && (hoursSince(c.since, now) ?? 0) > OLD_H;
  const stale = cards.filter(old);
  const by = (k: Stage) => cards.filter((c) => c.stage === k && !old(c)).sort((x, y) => String(x.since ?? '').localeCompare(String(y.since ?? '')));
  const late = (c: Card) => { const st = STAGES.find((x) => x.k === c.stage)!; return (hoursSince(c.since, now) ?? 0) > st.lateH; };
  // one calm two-line row per batch (owner 09-12-2026 "looks cluttered"): machine · batch · wait, then what it is and one short next step.
  // Only a late wait is red; the full step text is on the button's name and on the batch page, with every other choice.
  const card = (c: Card) => {
    const h = hoursSince(c.since, now); const isLate = late(c) && !old(c);
    const mc = c.machine?.code ?? c.batch.last_cycle?.machine ?? null;
    const sub = mc ? c.sub.replace(new RegExp(`^${mc} · |\\s+on ${mc}(?= ·|$)`), '') : c.sub;
    return (
      <li key={c.id} className="cv-row flex items-center gap-3 px-3 py-2.5" aria-label={`${c.title} · ${STAGES.find((x) => x.k === c.stage)!.label}`}>
        <Link href={`/batch?id=${c.batch.id}`} className="flex min-w-0 flex-1 items-center gap-3">
          <span className={`flex h-9 w-11 shrink-0 items-center justify-center rounded-lg text-[11px] font-black tracking-tight ${mc ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-400'}`} aria-label={mc ? `Machine ${mc}` : 'No machine yet'}>{mc ?? 'new'}</span>
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-2"><b className="truncate leading-tight">{c.title}</b>
              {h != null && <span className={`ml-auto shrink-0 text-xs tabular-nums ${isLate ? 'font-semibold text-red-700' : 'text-slate-500'}`}>{isLate && <span aria-hidden className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-red-600 align-middle" />}{c.running ? `${Math.round(h)} h` : waitText(h)}</span>}</span>
            <span className="block truncate text-xs text-slate-500">{c.done.length > 0 && <span className="font-semibold text-emerald-700">✓ {c.done.join(' ✓ ')} · </span>}{sub}</span></span>
        </Link>
        {c.action && <Link href={c.action.href} aria-label={c.action.label.replace(/\s*→$/, '')} className="press flex h-9 shrink-0 items-center rounded-full bg-sky-50 px-3 text-xs font-semibold text-sky-800 ring-1 ring-inset ring-sky-200">{shortStep(c.action.label)}</Link>}
      </li>);
  };
  const pick = (k: Stage | null) => { setOnly(k); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const lateN = cards.filter((c) => late(c) && !old(c)).length;
  return (
    <Page title="Batches" sub={`${all.length - all.filter(old).length} active${lateN ? ` · ${lateN} waiting too long` : ''}${free ? ` · ${free} machine${free > 1 ? 's' : ''} free` : ''}${cached ? ' · saved copy (offline)' : ''}`} wide
      action={can('floor.load_batch') ? <Button onClick={() => { setMaking(true); window.scrollTo(0, 0); }}>Make a batch</Button> : undefined}>
      {/* search + stage buttons stay at the top while scrolling (owner 06-12 / 09-12-2026); a tap shows only that stage */}
      <div className="under-bar lg-bar sticky z-30 -mx-4 px-4 pt-2 lg:mx-0 lg:rounded-2xl lg:px-2">
      <input value={q} onChange={(e) => setQ(e.target.value)} type="search" aria-label="Search batches" placeholder="Search batch, machine, CH no., recipe"
        className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base lg:max-w-sm" />
      {STAGES.filter((st) => by(st.k).length).length > 1 && <nav aria-label="Stages" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 py-2 [scrollbar-width:none] lg:mx-0 lg:px-0">
        <button onClick={() => pick(null)} aria-pressed={!only} className={`press flex min-h-10 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold ${!only ? 'btn-liquid text-white' : 'btn-glass text-slate-800'}`}>
          All<span className={`rounded-full px-1.5 text-xs tabular-nums ${!only ? 'bg-white/20' : 'bg-slate-100'}`}>{cards.length - stale.length}</span></button>
        {STAGES.filter((st) => by(st.k).length).map((st) => { const n = by(st.k).length; const l = by(st.k).filter(late).length; const on = only === st.k;
          return <button key={st.k} onClick={() => pick(on ? null : st.k)} aria-pressed={on} className={`press flex min-h-10 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold ${on ? 'btn-liquid text-white' : 'btn-glass text-slate-800'}`}>
            {st.label}<span className={`rounded-full px-1.5 text-xs tabular-nums ${l ? 'bg-red-600 text-white' : on ? 'bg-white/20' : 'bg-slate-100'}`}>{n}</span></button>; })}
      </nav>}
      </div>
      <div className="flex flex-col gap-5 lg:-mx-4 lg:flex-row lg:gap-3 lg:overflow-x-auto lg:px-4 lg:pb-3">
        {STAGES.filter((st) => !only || st.k === only).map((st) => { const list = by(st.k); const more = list.length > SHOW + 2 && !open.has(st.k) && !t && !only;
          return (
            <section key={st.k} id={`stage-${st.k}`} aria-label={st.label} className={`lg:w-72 lg:shrink-0 ${list.length ? '' : 'hidden'}`}>
              <h2 className="mb-1.5 flex items-baseline gap-2 px-1"><span className="text-sm font-semibold uppercase tracking-wide text-slate-700">{st.label} <span className="text-slate-400">{list.length}</span></span>
                <span className="truncate text-xs text-slate-400">{st.hint}</span></h2>
              <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-900/5">{(more ? list.slice(0, SHOW) : list).map(card)}</ul>
              {more && <button onClick={() => setOpen((x) => new Set(x).add(st.k))} className="mt-1 flex min-h-11 w-full items-center justify-center text-sm font-semibold text-slate-600">Show all {list.length}</button>}
            </section>);
        })}
      </div>
      {/* old batches (idle over 30 days): no long list, only a count; a search finds them (owner 09-12-2026) */}
      {stale.length > 0 && !only && (t
        ? <section aria-label="Old, not closed"><h2 className="mb-1.5 px-1 text-sm font-semibold uppercase tracking-wide text-slate-700">Old, not closed <span className="text-slate-400">{stale.length}</span></h2>
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-900/5 lg:max-w-xl">{stale.slice(0, 30).map(card)}</ul>
            {stale.length > 30 && <p className="px-1 pt-1 text-xs text-slate-500">Showing 30 of {stale.length}. Type more of the number to narrow it.</p>}</section>
        : <p className="px-1 text-sm text-slate-500" aria-label="Old batches">{all.filter(old).length} old batches (idle over 30 days) are not listed · search to open one.</p>)}
      {only && !by(only).length && <Empty>No batch in this stage.</Empty>}
      {!cards.length && t && <Empty>No batch matches “{q}”.</Empty>}
      {!all.length && <Empty>No batch yet. Make one, then start it on a cleaned machine.</Empty>}
      <div className="flex flex-wrap gap-x-5 px-1 text-sm"><Link href="/final" className="flex min-h-11 items-center font-medium text-slate-600 underline">Final · issue to owner</Link>{can('admin.manage') && <Link href="/hold" className="flex min-h-11 items-center font-medium text-slate-600 underline">Hold pieces box</Link>}</div>
    </Page>);
}
export default function BatchesPage() { return <Suspense fallback={<p className="p-6 text-slate-500">Loading…</p>}><BatchesInner /></Suspense>; }
