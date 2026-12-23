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
import ContinueBatch from '@/components/floor/ContinueBatch';
import { isOwner } from '@/lib/desk';
import RevealText from '@/components/RevealText';
import { PhotoCard, PhotoGrid, PhotoPeek, useListView, ViewToggle } from '@/components/Thumb';
import { ResultPeek, useResultThumb } from '@/components/ResultThumb';

function ResultOrPeek({ id, label }: { id: string; label: string }) {
  const r = useResultThumb('batch', id);
  return r ? <ResultPeek kind="batch" id={id} label={label} /> : <PhotoPeek kind="batch" id={id} label={label} />;
}
import { BatchName, Button, Empty, Loading, nameMatch, Page, Pill } from '@/components/ui';
import { batchTitle, floorNow, hhmm, hoursSince, useFloor } from '@/lib/floor';
import { warmGalleries } from '@/lib/thumbs';
import { type Card, flowCards, machineOf, runOf, type Stage, STAGES, waitText } from '@/lib/flow';
import { useSession } from '@/lib/session';
import { useKept } from '@/lib/keep';
import { useTrialIds } from '@/lib/trial';

const OLD_H = 30 * 24; const SHOW = 5;
/** who acts in each state: the lab, the machine, or another department */
const GROUP: Record<Stage, 'lab' | 'machine' | 'away'> = { layout: 'lab', ready: 'lab', growing: 'machine', ended: 'lab', laser: 'away', lasered: 'lab', polish: 'away', polished: 'lab', final: 'lab' };
const BG = { lab:'bg-sky-500', machine:'bg-emerald-500', away:'bg-violet-400' } as const;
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
  const { floor, pieces, cached } = useFloor(); const { can: canP, person, boot } = useSession();
  // owner 19-12-2026: the owner only looks — no Make a batch, no step buttons (Checklist, Load, Start, To laser …); an admin keeps all
  const owner = isOwner(person, boot); const can = (k: string) => !owner && canP(k);
  const params = useSearchParams(); const router = useRouter();
  // links straight into Same-batch continuation (owner 21-12-2026): ?make=1&continue=P1084 or ?mode=same&batch=P1084 (batch no or id)
  const contKey = params.get('continue') ?? (params.get('mode') === 'same' ? params.get('batch') : null);
  const wantMake = params.get('make') === '1' || params.get('mode') === 'same' || params.get('continue') != null;
  const [making, setMaking] = useState(wantMake); const [mode, setMode] = useState<'new' | 'same'>(contKey != null || params.get('mode') === 'same' ? 'same' : 'new');
  const trialSet = useTrialIds(); const [q, setQ] = useKept('batches.q', ''); const [open, setOpen] = useState<Set<string>>(new Set()); const [sel, setSel] = useKept<Stage | null>('batches.stage', null);   // kept for Back (owner 14-12-2026)
  const [now, setNow] = useState(() => Date.now());
  const [view, setView] = useListView('batches');   // [ List | Photos ] (owner 16-12-2026), remembered on this phone
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  useEffect(() => { setMaking(wantMake); if (wantMake && (contKey != null || params.get('mode') === 'same')) setMode('same'); }, [params, wantMake, contKey]);
  // photo links of every batch behind the board, so a batch opens with its photos in place (owner 23-12-2026)
  const any = !!floor; useEffect(() => { if (!any) return; const t = setTimeout(() => void warmGalleries('batch', flowCards(floorNow()!).map((c) => c.batch.id), false).catch(() => {}), 1000); return () => clearTimeout(t); }, [any]);
  if (!floor) return <Loading text="Loading batches…" hint="First time needs internet" />;
  const stop = () => { setMaking(false); router.replace('/batches'); window.scrollTo(0, 0); };

  if (making) return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-6 pt-4">
      <div className="mb-3 flex items-center gap-3">
        <button onClick={stop} aria-label="Back" className="-ml-2 flex h-11 w-11 items-center justify-center rounded-full text-xl text-slate-600 hover:bg-slate-100">←</button>
        <p className="text-sm text-slate-500">Pick the machine and run name: the batch is known by them (e.g. PE01 · May 01 ’26).</p>
      </div>
      {/* two modes (owner 19-12-2026, PR #3): a new / mixed batch, or the same batch back in after a cycle (weight + heights + photo only) */}
      <div className="mb-3 grid grid-cols-2 gap-2" role="tablist" aria-label="Make a batch">
        {(['new', 'same'] as const).map((k) => <button key={k} type="button" role="tab" aria-selected={mode === k} onClick={() => setMode(k)}
          className={`h-11 rounded-xl text-sm font-semibold ring-1 ${mode === k ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-300'}`}>
          {k === 'new' ? 'New / mixed batch' : 'Same-batch continuation'}</button>)}
      </div>
      {mode === 'new' ? <LoadBatch floor={floor} pieces={pieces} done={stop} pick={params.get('pick') ?? undefined} /> : <ContinueBatch key={contKey ?? ''} floor={floor} done={stop} initial={contKey} />}
    </main>);

  const all = flowCards(floor); const t = q.trim().toLowerCase(); const trialIds = trialSet;
  const cards = t ? all.filter((c) => nameMatch(t, `${c.title} ${c.sub} ${c.machine?.code ?? ''} ${c.batch.last_cycle?.machine ?? ''} ${c.batch.last_cycle?.chocolate?.chocolate_no ?? ''} ${c.batch.recipe ?? ''} ${runOf(c) ?? ''} ${batchTitle(c.batch, '', machineOf(c))} ${(c.batch.former_nos ?? []).map((f) => f.no).join(' ')}${trialIds.has(c.batch.id) ? ' · TR' : ''}`)) : all;   // "P09 may" finds PE09 · MAY-… (owner 10-12-2026)
  const free = floor.machines.filter((m) => m.state === 'available' && !m.batch).length;
  // batches idle over 30 days (mostly never closed in Kodllin) go to one folded list so the live stages stay clean
  const old = (c: Card) => !c.running && (hoursSince(c.since, now) ?? 0) > OLD_H;
  // newest first → oldest last in every state, List and Photos (owner 20-12-2026): by the time it reached this state, then when it was made
  const newest = (x: Card, y: Card) => String(y.since ?? '').localeCompare(String(x.since ?? '')) || String(y.batch.loaded_at ?? '').localeCompare(String(x.batch.loaded_at ?? ''));
  const stale = cards.filter(old).sort(newest);
  const by = (k: Stage) => cards.filter((c) => c.stage === k && !old(c)).sort(newest);
  const late = (c: Card) => { const st = STAGES.find((x) => x.k === c.stage)!; return (hoursSince(c.since, now) ?? 0) > st.lateH; };
  // one calm two-line row per batch (owner 09-12-2026 "looks cluttered"): machine · batch · wait, then what it is and one short next step.
  // Only a late wait is red; the full step text is on the button's name and on the batch page, with every other choice.
  const card = (c: Card) => {
    const h = hoursSince(c.since, now); const isLate = late(c) && !old(c);
    const mc = machineOf(c);
    const sub = mc ? c.sub.replace(new RegExp(`^${mc} · |\\s+on ${mc}(?= ·|$)`), '') : c.sub;
    return (
      <li key={c.id} className="cv-row flex items-center gap-3 px-3 py-2.5" aria-label={`${c.title} · ${STAGES.find((x) => x.k === c.stage)!.label}`}>
        <Link href={`/batch?id=${c.batch.id}`} className="flex min-w-0 flex-1 items-center gap-3">
          <span className="min-w-0 flex-1">
            {/* the batch goes by its machine · run name (owner 10-12-2026); the batch no. follows it, smaller */}
            <span className="flex items-center gap-2">{mc || runOf(c) ? <span className="flex min-w-0 text-[15px]"><BatchName machine={mc} run={runOf(c)} asTitle /></span> : <span className="truncate text-[15px] font-semibold text-slate-900">{c.title}</span>}
              {c.batch.final && <span className="shrink-0 rounded-md bg-violet-500/10 px-1.5 py-0.5 text-[11px] font-semibold text-violet-800">Final</span>}
              {trialIds.has(c.batch.id) && <span className="shrink-0 rounded-md bg-amber-400/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">TR</span>}
              {h != null && <span className={`ml-auto shrink-0 text-xs tabular-nums ${isLate ? 'font-semibold text-red-700' : 'text-slate-500'}`}>{isLate && <span aria-hidden className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-red-600 align-middle" />}{c.running ? hhmm(h) : waitText(h)}</span>}</span>
            <RevealText className="text-xs text-slate-500">{(mc || runOf(c)) && <span className="text-slate-600">{c.title} · </span>}{c.done.length > 0 && <span className="font-semibold text-emerald-700">✓ {c.done.join(' ✓ ')} · </span>}{sub}</RevealText></span>
        </Link>
        {/* the latest cycle result photo of the lot first (owner 20-12-2026); else the 📷 of its newest photo */}
        {c.batch.cycles_done > 0 ? <ResultOrPeek id={c.batch.id} label={c.title} /> : <PhotoPeek kind="batch" id={c.batch.id} label={c.title} />}
        {c.action && !owner && <Link href={c.action.href} aria-label={c.action.label.replace(/\s*→$/, '')} className="press flex h-9 shrink-0 items-center rounded-full bg-sky-500/10 px-3 text-xs font-medium text-sky-800">{shortStep(c.action.label)}</Link>}
      </li>);
  };
  // Photos view (owner 16-12-2026): a framed photo and the three cues that identify the batch: name, weight · height, state
  const photoCard = (c: Card) => {
    const mc = machineOf(c); const b = c.batch;
    const hs = Object.values(b.last_cycle?.final_heights ?? {}).filter((x): x is number => x != null).map(Number);
    const h = hs.length ? hs : b.cells.map((x) => x.start_height).filter((x): x is number => x != null).map(Number);
    const avg = h.length ? h.reduce((x, y) => x + y, 0) / h.length : null;
    return <PhotoCard key={c.id} kind="batch" id={b.id} href={`/batch?id=${b.id}`} label={c.title}
      title={mc || runOf(c) ? <BatchName machine={mc} run={runOf(c)} asTitle /> : <span className="truncate font-semibold text-slate-900">{c.title}</span>}
      line={[b.total_weight ? `${Number(b.total_weight).toFixed(2)} ct` : null, avg != null ? `${avg.toFixed(2)} mm` : null, `${b.cells.length} pcs`].filter(Boolean).join(' · ')}
      pill={<Pill tone={late(c) && !old(c) ? 'red' : 'blue'}>{STAGES.find((x) => x.k === c.stage)!.label}</Pill>} />;
  };
  const rows = (list: Card[]) => view === 'photos'
    ? <PhotoGrid cards={list.map(photoCard)} />
    : <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-900/5">{list.map(card)}</ul>;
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
      <div className="under-bar hide-with-bar solid-bar sticky z-30 -mx-4 space-y-2 px-4 py-2 lg:mx-0 lg:rounded-2xl lg:px-2">
        {live.length > 0 && <nav aria-label="Batch states" ref={(n) => { const b = n?.querySelector<HTMLElement>('[data-on]'); if (n && b && (b.offsetLeft < n.scrollLeft || b.offsetLeft + b.offsetWidth > n.scrollLeft + n.clientWidth)) n.scrollLeft = b.offsetLeft - 16; }} className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] lg:mx-0 lg:flex-wrap lg:px-0">
          {live.map((st) => { const n = by(st.k).length; const l = by(st.k).filter(late).length; const on = cur === st.k && !t;
            return <button key={st.k} type="button" data-on={on || undefined} onClick={() => pick(st.k)} aria-pressed={on} aria-label={`${st.label} ${n}${l ? `, ${l} late` : ''}`}
              className={`press flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full pl-2.5 pr-3 text-[13px] font-medium ${on ? 'bg-slate-800 text-white' : 'bg-white text-slate-700 ring-1 ring-inset ring-slate-900/10'}`}>
              <span aria-hidden className={`h-2 w-2 rounded-full ${BG[GROUP[st.k]]}`} />{st.label}
              <b className={`tabular-nums ${on ? 'text-white' : 'text-slate-900'}`}>{n}</b>
              {l > 0 && <span className={`rounded-full px-1.5 text-[11px] font-semibold tabular-nums leading-4 ${on ? 'bg-red-500 text-white' : 'bg-red-500/15 text-red-700'}`}>{l}</span>}
            </button>; })}
        </nav>}
        <div className="flex items-center gap-2"><input value={q} onChange={(e) => setQ(e.target.value)} type="search" aria-label="Search batches" placeholder="Search: P09 May, batch, CH no."
          className="min-h-11 w-full min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 text-base lg:max-w-sm" /><ViewToggle value={view} onChange={setView} /></div>
      </div>
      <div className={`flex flex-col gap-5 ${view === 'photos' ? '' : 'lg:-mx-4 lg:flex-row lg:gap-3 lg:overflow-x-auto lg:px-4 lg:pb-3'}`}>
        {shown.map((st) => { const list = by(st.k); const more = list.length > SHOW + 2 && !open.has(st.k) && !t;
          return (
            <section key={st.k} id={`stage-${st.k}`} aria-label={st.label} className={`${view === 'photos' ? '' : 'lg:w-72 lg:shrink-0'} ${list.length ? '' : 'hidden'}`}>
              <h2 className="mb-2 flex items-center gap-2 px-1">
                <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${BG[GROUP[st.k]]}`} />
                <span className="text-[15px] font-semibold text-slate-800">{st.label}</span><span className="tabular-nums text-slate-500">{list.length}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-slate-500">{st.hint}</span>
                {list.filter(late).length > 0 && <span className="shrink-0 rounded-full bg-red-500/15 px-2 text-[11px] font-semibold leading-5 text-red-700">{list.filter(late).length} late</span>}</h2>
              {rows(more ? list.slice(0, SHOW) : list)}
              {more && <button onClick={() => setOpen((x) => new Set(x).add(st.k))} className="mt-1 flex min-h-11 w-full items-center justify-center text-sm font-semibold text-slate-600">Show all {list.length}</button>}
            </section>);
        })}
      </div>
      {/* old batches (idle over 30 days): no long list, only a count; a search finds them (owner 09-12-2026) */}
      {stale.length > 0 && (t
        ? <section aria-label="Old, not closed"><h2 className="mb-1.5 px-1 text-[15px] font-semibold text-slate-700">Old, not closed <span className="text-slate-500">{stale.length}</span></h2>
            {rows(stale.slice(0, 30))}
            {stale.length > 30 && <p className="px-1 pt-1 text-xs text-slate-500">Showing 30 of {stale.length}. Type more of the number to narrow it.</p>}</section>
        : <p className="px-1 text-sm text-slate-500" aria-label="Old batches">{all.filter(old).length} old batches (idle over 30 days) are not listed · search to open one.</p>)}
      {!cards.length && t && <Empty>No batch matches “{q}”.</Empty>}
      {!all.length && <Empty>No batch yet. Make one, then start it on a cleaned machine.</Empty>}
      <div className="flex flex-wrap gap-x-5 px-1 text-sm">{!owner && <Link href="/final" className="flex min-h-11 items-center font-medium text-slate-600 underline">Final · issue to owner</Link>}{can('admin.manage') && <Link href="/hold" className="flex min-h-11 items-center font-medium text-slate-600 underline">Hold pieces box</Link>}</div>
    </Page>);
}
export default function BatchesPage() { return <Suspense fallback={<Loading text="Loading…" />}><BatchesInner /></Suspense>; }
