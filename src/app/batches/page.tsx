'use client';
// Batches = the Flow board (owner 05-12-2026): every batch in its stage of the loop (layout → ready → growing → ended → laser → polish →
// next cycle, and final), how long it has waited, and its one next step.
// Batches (owner 03-12-2026): batches are made here, without a machine. A machine runs one batch at a time;
// when a cycle ends the machine is freed and the batch waits here for its next cycle on any cleaned machine.
// At its first start the batch gets the machine code in its number (P00337 → PE20/P00337) and keeps it.
import { PeCode } from '@/components/PeCode';
import { type CSSProperties, Suspense, useEffect, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import LoadBatch from '@/components/floor/LoadBatch';
import ContinueBatch from '@/components/floor/ContinueBatch';
import { isOwner } from '@/lib/desk';
import BatchCard from '@/components/BatchCard';
import { PhotoCard, PhotoGrid, useListView, ViewToggle } from '@/components/Thumb';

/** the state a batch's cover photo depends on: it is asked again when a cycle starts or ends */
const coverRev = (c: Card) => `${c.stage}:${c.batch.cycles_done}`;
import { Button, Empty, Loading, nameMatch, Page, Pill } from '@/components/ui';
import { batchTitle, floorNow, hoursSince, loadedWeight, useFloor, batchHint } from '@/lib/floor';
import { warmGalleries } from '@/lib/thumbs';
import { type Card, flowCards, machineOf, runOf, type Stage, STAGES } from '@/lib/flow';
import { useSession } from '@/lib/session';
import { useKept } from '@/lib/keep';
import { useTrialIds } from '@/lib/trial';

const OLD_H = 30 * 24; const SHOW = 6;
/** who acts in each state: the lab, the machine, or another department */
const GROUP: Record<Stage, 'lab' | 'machine' | 'away'> = { layout: 'lab', ready: 'lab', growing: 'machine', ended: 'lab', laser: 'away', lasered: 'lab', polish: 'away', polished: 'lab', final: 'lab' };
const BG = { lab:'bg-sky-500', machine:'bg-emerald-500', away:'bg-violet-400' } as const;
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
  // the state tapped while searching (owner 25-12-2026): it narrows the hits, a second tap shows all states again. Its own memory: the state open without a search stays
  const [hit, setHit] = useKept<Stage | null>('batches.hit', null);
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
        <p className="text-sm text-slate-500">Ready before the machine is free: pick the holder and the pieces, then save.</p>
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
  // one card per batch (owner 24-12-2026, was a row in a list): BatchCard; an old batch never counts as late
  const card = (c: Card) => { const st = STAGES.find((x) => x.k === c.stage)!;
    return <BatchCard key={c.id} c={c} hours={hoursSince(c.since, now)} limit={old(c) || !Number.isFinite(st.lateH) ? undefined : st.lateH} edge={BG[GROUP[c.stage]]} stage={st.label} trial={trialIds.has(c.batch.id)} step={!owner} rev={coverRev(c)} />; };
  // Photos view (owner 16-12-2026): a framed photo and the three cues that identify the batch: name, weight · height, state
  const photoCard = (c: Card) => {
    const mc = machineOf(c); const b = c.batch;
    const hs = Object.values(b.last_cycle?.final_heights ?? {}).filter((x): x is number => x != null).map(Number);
    const h = hs.length ? hs : b.cells.map((x) => x.start_height).filter((x): x is number => x != null).map(Number);
    const avg = h.length ? h.reduce((x, y) => x + y, 0) / h.length : null;
    const wt = loadedWeight(b);   // what it weighs now, not what was loaded once (25-12-2026)
    return <PhotoCard key={c.id} kind="batch" id={b.id} rev={coverRev(c)} href={`/batch?id=${b.id}`} label={c.title}
      title={<PeCode no={b.batch_no ?? c.title} hint={{ ...batchHint(b, c.machine), trial: trialIds.has(b.id) }} now />}
      line={[wt ? `${wt.toFixed(2)} ct` : null, avg != null ? `${avg.toFixed(2)} mm` : null, `${b.cells.length} pcs`].filter(Boolean).join(' · ')}
      pill={<Pill tone={late(c) && !old(c) ? 'red' : 'blue'}>{STAGES.find((x) => x.k === c.stage)!.label}</Pill>} />;
  };
  const rows = (list: Card[]) => view === 'photos'
    ? <PhotoGrid cards={list.map(photoCard)} />
    : <ul className="grid gap-3 lg:grid-cols-2">{list.map(card)}</ul>;
  // one state at a time (owner 09-12-2026): the state map shows every state with its count; the list shows the one tapped.
  // It opens on the first state (in flow order) with a late batch, else the first lab step that has batches, else Growing.
  const live = STAGES.filter((st) => by(st.k).length);
  const auto = live.find((st) => by(st.k).some(late)) ?? live.find((st) => GROUP[st.k] === 'lab') ?? live[0];
  const cur = sel && by(sel).length ? sel : auto?.k ?? null;
  const only = t && hit && by(hit).length ? hit : null;   // no hit left in that state: all of them again
  const pick = (k: Stage) => { if (t) setHit(only === k ? null : k); else setSel(k); if (window.scrollY > 120) window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const shown = STAGES.filter((st) => (t ? !only || st.k === only : st.k === cur)); const olds = only ? stale.filter((c) => c.stage === only) : stale;
  return (
    <Page title="Batches" sub={[free ? `${free} machine${free > 1 ? 's' : ''} free` : 'no machine free', cached ? 'saved copy (offline)' : null].filter(Boolean).join(' · ')} wide
      action={can('floor.load_batch') ? <Button onClick={() => { setMaking(true); window.scrollTo(0, 0); }}>Make a batch</Button> : undefined}>
      {/* one slim sticky bar (owner 09-12-2026): state badges in one row + search. It slides away while scrolling down the list
          and comes back on any scroll up, with the top bar, so the batches get the screen */}
      <div className="under-bar hide-with-bar solid-bar sticky z-30 -mx-4 space-y-2 px-4 py-2 lg:mx-0 lg:rounded-2xl lg:px-2">
        {/* every state in view at once (owner 24-12-2026): even columns, two short rows on a phone, one on a computer; nothing is cut or scrolls away */}
        {live.length > 0 && <nav aria-label="Batch states" className="grid grid-cols-[repeat(var(--m),minmax(0,1fr))] gap-1.5 lg:grid-cols-[repeat(var(--d),minmax(0,1fr))]"
          style={{ '--m': live.length > 5 ? Math.ceil(live.length / 2) : live.length, '--d': live.length } as CSSProperties}>
          {live.map((st) => { const n = by(st.k).length; const l = by(st.k).filter(late).length; const on = t ? only === st.k : cur === st.k;
            return <button key={st.k} type="button" onClick={() => pick(st.k)} aria-pressed={on} aria-label={`${st.label} ${n}${l ? `, ${l} late` : ''}`}
              className={`press relative flex min-h-12 min-w-0 flex-col items-center justify-center overflow-hidden rounded-xl px-0.5 pb-1.5 pt-1 ${on ? 'bg-slate-800 text-white' : 'bg-white text-slate-700 ring-1 ring-inset ring-slate-900/10'}`}>
              <span className="flex items-center gap-1"><b className={`text-base leading-tight tabular-nums ${on ? 'text-white' : 'text-slate-900'}`}>{n}</b>
                {l > 0 && <span className={`rounded-full px-1.5 text-[10px] font-semibold tabular-nums leading-4 ${on ? 'bg-red-600 text-white' : 'bg-red-500/15 text-red-700'}`}>{l} late</span>}</span>
              <span className="max-w-full text-center text-[11px] font-medium leading-tight">{st.short}</span>
              <span aria-hidden className={`absolute inset-x-3 bottom-0 h-[3px] rounded-t-full ${BG[GROUP[st.k]]}`} />
            </button>; })}
        </nav>}
        <div className="flex items-center gap-2"><input value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value.trim()) setHit(null); }} type="search" aria-label="Search batches" placeholder="Search: P09 May, batch, CH no."
          className="min-h-11 w-full min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 text-base lg:max-w-sm" /><ViewToggle value={view} onChange={setView} /></div>
      </div>
      <div className="flex flex-col gap-5">
        {shown.map((st) => { const list = by(st.k); const more = list.length > SHOW + 2 && !open.has(st.k) && !t;
          return (
            <section key={st.k} id={`stage-${st.k}`} aria-label={st.label} className={list.length ? '' : 'hidden'}>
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
      {(t ? olds : stale).length > 0 && (t
        ? <section aria-label="Old, not closed"><h2 className="mb-1.5 px-1 text-[15px] font-semibold text-slate-700">Old, not closed <span className="text-slate-500">{olds.length}</span></h2>
            {rows(olds.slice(0, 30))}
            {olds.length > 30 && <p className="px-1 pt-1 text-xs text-slate-500">Showing 30 of {olds.length}. Type more of the number to narrow it.</p>}</section>
        : <p className="px-1 text-sm text-slate-500" aria-label="Old batches">{all.filter(old).length} old batches (idle over 30 days) are not listed · search to open one.</p>)}
      {!cards.length && t && <Empty>No batch matches “{q}”.</Empty>}
      {!all.length && <Empty>No batch yet. Make one, then start it on a cleaned machine.</Empty>}
      <div className="flex flex-wrap gap-x-5 px-1 text-sm">{!owner && <Link href="/final" className="flex min-h-11 items-center font-medium text-slate-600 underline">Final · issue to owner</Link>}{can('admin.manage') && <Link href="/hold" className="flex min-h-11 items-center font-medium text-slate-600 underline">Hold pieces box</Link>}</div>
    </Page>);
}
export default function BatchesPage() { return <Suspense fallback={<Loading text="Loading…" />}><BatchesInner /></Suspense>; }
