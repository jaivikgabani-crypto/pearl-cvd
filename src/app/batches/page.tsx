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
import { Button, Empty, Page, RunBadge } from '@/components/ui';
import { batchMatches, hoursSince, useFloor } from '@/lib/floor';
import { type Card, flowCards, runOf, type Stage, STAGES, waitText } from '@/lib/flow';
import { useSession } from '@/lib/session';

const OLD_H = 30 * 24; const SHOW = 5;
/** who acts in each state: the lab, the machine, or another department */
const GROUP: Record<Stage, 'lab' | 'machine' | 'away'> = { layout: 'lab', ready: 'lab', growing: 'machine', ended: 'lab', laser: 'away', lasered: 'lab', polish: 'away', polished: 'lab', final: 'lab' };
const BG = { lab:'bg-sky-500', machine:'bg-emerald-500', away:'bg-violet-400' } as const;
const DOT = { lab: 'border-sky-500', machine: 'border-emerald-500', away: 'border-violet-400' } as const;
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
  const [q, setQ] = useState(''); const [open, setOpen] = useState<Set<string>>(new Set()); const [sel, setSel] = useState<Stage | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  useEffect(() => { setMaking(params.get('make') === '1'); }, [params]);
  if (!floor) return <p className="p-6 text-slate-600">Loading batches… (first time needs internet)</p>;
  const stop = () => { setMaking(false); router.replace('/batches'); window.scrollTo(0, 0); };

  if (making) return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-6 pt-4">
      <div className="mb-3 flex items-center gap-3">
        <button onClick={stop} aria-label="Back" className="-ml-2 flex h-11 w-11 items-center justify-center rounded-full text-xl text-slate-600 hover:bg-slate-100">←</button>
        <p className="text-sm text-slate-500">Pick the machine and run name: the batch is known by them (e.g. PE01 MAY01-26).</p>
      </div>
      <LoadBatch floor={floor} pieces={pieces} done={stop} />
    </main>);

  const all = flowCards(floor); const t = q.trim().toLowerCase();
  const cards = t ? all.filter((c) => batchMatches(c.batch, t) || `${c.title} ${c.sub} ${c.machine?.code ?? ''} ${c.batch.last_cycle?.chocolate?.chocolate_no ?? ''} ${c.batch.recipe ?? ''} ${runOf(c) ?? ''} ${(c.batch.former_nos ?? []).map((f) => f.no).join(' ')}`.toLowerCase().includes(t)) : all;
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
            <span className="flex items-center gap-2"><b className="truncate leading-tight">{c.title}</b>
              {c.batch.ident_run ? c.batch.batch_no && <span className="shrink-0 text-xs text-slate-500">{c.batch.batch_no}</span> : <RunBadge run={runOf(c)} machine={mc} />}
              {h != null && <span className={`ml-auto shrink-0 text-xs tabular-nums ${isLate ? 'font-semibold text-red-700' : 'text-slate-500'}`}>{isLate && <span aria-hidden className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-red-600 align-middle" />}{c.running ? `${Math.round(h)} h` : waitText(h)}</span>}</span>
            <span className="block truncate text-xs text-slate-500">{c.done.length > 0 && <span className="font-semibold text-emerald-700">✓ {c.done.join(' ✓ ')} · </span>}{sub}</span></span>
        </Link>
        {c.action && <Link href={c.action.href} aria-label={c.action.label.replace(/\s*→$/, '')} className="press flex h-9 shrink-0 items-center rounded-full bg-sky-50 px-3 text-xs font-semibold text-sky-800 ring-1 ring-inset ring-sky-200">{shortStep(c.action.label)}</Link>}
      </li>);
  };
  // one state at a time (owner 09-12-2026): the state map shows every state with its count; the list shows the one tapped.
  // It opens on the first state (in flow order) with a late batch, else the first lab step that has batches, else Growing.
  const live = STAGES.filter((st) => by(st.k).length);
  const auto = live.find((st) => by(st.k).some(late)) ?? live.find((st) => GROUP[st.k] === 'lab') ?? live[0];
  const cur = sel && by(sel).length ? sel : auto?.k ?? null;
  const pick = (k: Stage) => { setSel(k); if (window.scrollY > 120) window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const shown = STAGES.filter((st) => (t ? true : st.k === cur));
  return (
    <Page title="Batches" sub={[free ? `${free} machine${free > 1 ? 's' : ''} free` : 'no machine free', cached ? 'saved copy (offline)' : null].filter(Boolean).join(' · ')} wide
      action={can('floor.load_batch') ? <Button onClick={() => { setMaking(true); window.scrollTo(0, 0); }}>Make a batch</Button> : undefined}>
      {/* one slim sticky bar (owner 09-12-2026): state badges in one row + search. It slides away while scrolling down the list
          and comes back on any scroll up, with the top bar, so the batches get the screen */}
      <div className="under-bar hide-with-bar lg-bar sticky z-30 -mx-4 space-y-2 px-4 py-2 lg:mx-0 lg:rounded-2xl lg:px-2">
        {live.length > 0 && <nav aria-label="Batch states" ref={(n) => { const b = n?.querySelector<HTMLElement>('[data-on]'); if (n && b && (b.offsetLeft < n.scrollLeft || b.offsetLeft + b.offsetWidth > n.scrollLeft + n.clientWidth)) n.scrollLeft = b.offsetLeft - 16; }} className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] lg:mx-0 lg:flex-wrap lg:px-0">
          {live.map((st) => { const n = by(st.k).length; const l = by(st.k).filter(late).length; const on = cur === st.k && !t;
            return <button key={st.k} type="button" data-on={on || undefined} onClick={() => pick(st.k)} aria-pressed={on} aria-label={`${st.label} ${n}${l ? `, ${l} late` : ''}`}
              className={`press flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full pl-2.5 pr-3 text-[13px] font-semibold ${on ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 ring-1 ring-inset ring-slate-900/10'}`}>
              <span aria-hidden className={`h-2 w-2 rounded-full ${BG[GROUP[st.k]]}`} />{st.label}
              <b className={`tabular-nums ${on ? 'text-white' : 'text-slate-900'}`}>{n}</b>
              {l > 0 && <span className="rounded-full bg-red-600 px-1.5 text-[10px] font-bold tabular-nums leading-4 text-white">{l}</span>}
            </button>; })}
        </nav>}
        <input value={q} onChange={(e) => setQ(e.target.value)} type="search" aria-label="Search batches" placeholder="Machine + run (PE01 MAY01), batch, CH no."
          className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base lg:max-w-sm" />
      </div>
      <div className="flex flex-col gap-5 lg:-mx-4 lg:flex-row lg:gap-3 lg:overflow-x-auto lg:px-4 lg:pb-3">
        {shown.map((st) => { const list = by(st.k); const more = list.length > SHOW + 2 && !open.has(st.k) && !t;
          return (
            <section key={st.k} id={`stage-${st.k}`} aria-label={st.label} className={`lg:w-72 lg:shrink-0 ${list.length ? '' : 'hidden'}`}>
              <h2 className={`mb-2 flex items-center gap-2 rounded-xl border-l-4 px-3 py-2 ${DOT[GROUP[st.k]]} ${t ? 'bg-slate-100' : 'bg-slate-900 text-white'}`}>
                <span className="text-sm font-bold uppercase tracking-wide">{st.label}</span><b className="tabular-nums">{list.length}</b>
                <span className={`min-w-0 flex-1 truncate text-xs ${t ? 'text-slate-500' : 'text-white/70'}`}>{st.hint}</span>
                {list.filter(late).length > 0 && <span className="shrink-0 rounded-full bg-red-600 px-2 text-[11px] font-bold leading-5 text-white">{list.filter(late).length} late</span>}</h2>
              <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-900/5">{(more ? list.slice(0, SHOW) : list).map(card)}</ul>
              {more && <button onClick={() => setOpen((x) => new Set(x).add(st.k))} className="mt-1 flex min-h-11 w-full items-center justify-center text-sm font-semibold text-slate-600">Show all {list.length}</button>}
            </section>);
        })}
      </div>
      {/* old batches (idle over 30 days): no long list, only a count; a search finds them (owner 09-12-2026) */}
      {stale.length > 0 && (t
        ? <section aria-label="Old, not closed"><h2 className="mb-1.5 px-1 text-sm font-semibold uppercase tracking-wide text-slate-700">Old, not closed <span className="text-slate-400">{stale.length}</span></h2>
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-900/5 lg:max-w-xl">{stale.slice(0, 30).map(card)}</ul>
            {stale.length > 30 && <p className="px-1 pt-1 text-xs text-slate-500">Showing 30 of {stale.length}. Type more of the number to narrow it.</p>}</section>
        : <p className="px-1 text-sm text-slate-500" aria-label="Old batches">{all.filter(old).length} old batches (idle over 30 days) are not listed · search to open one.</p>)}
      {!cards.length && t && <Empty>No batch matches “{q}”.</Empty>}
      {!all.length && <Empty>No batch yet. Make one, then start it on a cleaned machine.</Empty>}
      <div className="flex flex-wrap gap-x-5 px-1 text-sm"><Link href="/final" className="flex min-h-11 items-center font-medium text-slate-600 underline">Final · issue to owner</Link>{can('admin.manage') && <Link href="/hold" className="flex min-h-11 items-center font-medium text-slate-600 underline">Hold pieces box</Link>}</div>
    </Page>);
}
export default function BatchesPage() { return <Suspense fallback={<p className="p-6 text-slate-500">Loading…</p>}><BatchesInner /></Suspense>; }
