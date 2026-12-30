'use client';
// The Run Feed of a machine's run (owner 24-12-2026): the story bar on top (tap a dot → that moment), filter chips, then the run shift by
// shift on one rail. Signal only (owner 29-12-2026): milestones, changes and faults, one digest per shift with the steady readings folded
// into it, and everything a person entered. All rules live in lib/runFeed.ts and lib/runSignal.ts; this file only draws.
import FilterBar from '@/components/ui/FilterBar';
import { useMemo, useRef, useState } from 'react';
import { Glyph } from '@/components/Icon';
import FeedDetail, { RecipeBadge } from './FeedDetail';
import PhotoView from '@/components/PhotoView';
import { SHIFT_HOURS } from '@/lib/shift';
import { isResult, photoCaption } from '@/lib/thumbs';
import { fmtN } from '@/lib/runInsight';
import { type ArcKind, byShiftGroup, type Delta, type DefectChip, type EType, type FeedEntry, type FeedFilter, filtered, FILTERS, shiftOf, storyArc, dateShown } from '@/lib/runFeed';
import type { Photo } from '@/lib/runData';
import type { PhotoInfo } from '@/lib/photoInfo';

export type Entry = FeedEntry<Photo>;
type Look = { t: string; ic: string; dot: string; tag: string };
const EM = 'bg-emerald-50 text-emerald-700 ring-emerald-600/25', AM = 'bg-amber-50 text-amber-800 ring-amber-600/30', RD = 'bg-red-50 text-red-700 ring-red-600/30',
  SK = 'bg-slate-500/10 text-slate-900 ring-slate-500/25', VI = 'bg-violet-50 text-violet-700 ring-violet-600/25', SL = 'bg-slate-100 text-slate-600 ring-slate-500/25';
const LOOK: Record<EType, Look> = {
  reading: { t: 'Reading', ic: 'reading', dot: SL, tag: 'text-slate-700' }, defect: { t: 'Defect report', ic: 'defect', dot: RD, tag: 'text-red-800' }, start: { t: 'Start', ic: 'start', dot: EM, tag: 'text-emerald-800' },
  shutdown: { t: 'Shut down', ic: 'end', dot: AM, tag: 'text-amber-900' }, recipe: { t: 'Recipe', ic: 'pre', dot: SK, tag: 'text-slate-900' }, leak: { t: 'Leak test', ic: 'gap', dot: VI, tag: 'text-violet-900' },
  heat: { t: 'PE15', ic: 'heat', dot: AM, tag: 'text-amber-900' }, stage: { t: 'Chamber prep', ic: 'checklist', dot: SK, tag: 'text-slate-900' }, stop: { t: 'Methane stop', ic: 'idle', dot: AM, tag: 'text-amber-900' },
  resume: { t: 'Resume', ic: 'start', dot: EM, tag: 'text-emerald-800' }, result: { t: 'Cycle result', ic: 'result', dot: SK, tag: 'text-slate-900' }, clean: { t: 'Cleaning', ic: 'back', dot: EM, tag: 'text-emerald-800' },
  edit: { t: 'Admin edit', ic: 'override', dot: VI, tag: 'text-violet-900' },
  milestone: { t: 'Machine', ic: 'start', dot: EM, tag: 'text-slate-900' }, episode: { t: 'Change', ic: 'pre', dot: SK, tag: 'text-slate-900' }, digest: { t: 'Shift digest', ic: 'checklist', dot: SL, tag: 'text-slate-700' } };
export const entryTitle = (e: Pick<Entry, 'type' | 'tag'>) => e.tag ?? LOOK[e.type].t;
const ARC: Record<ArcKind, { t: string; ic: string; dot: string }> = { start: { t: 'Start', ic: 'start', dot: EM }, defect: { t: 'Defect', ic: 'defect', dot: AM }, change: { t: 'Changed', ic: 'pre', dot: SK }, recipe: { t: 'Recipe', ic: 'pre', dot: SK },
  plan: { t: 'Plan', ic: 'checklist', dot: SK }, stop: { t: 'Stop', ic: 'idle', dot: RD }, resume: { t: 'Resume', ic: 'start', dot: EM }, leak: { t: 'Leak rate failed', ic: 'gap', dot: RD }, escalation: { t: 'Escalation', ic: 'maintenance', dot: AM },
  heat: { t: 'PE15', ic: 'heat', dot: AM }, shutdown: { t: 'Shut down', ic: 'end', dot: AM }, result: { t: 'Result', ic: 'result', dot: SK } };
const BADGE = { green: 'bg-emerald-500/10 text-emerald-800', red: 'bg-red-500/10 text-red-800', violet: 'bg-violet-500/10 text-violet-900', amber: 'bg-amber-400/15 text-amber-900' } as const;
const TONE = { red: 'font-semibold text-red-800', amber: 'text-amber-800', sky: 'font-semibold text-slate-900', quote: 'text-slate-900' } as const;
const TZ = 'Asia/Kolkata';
const clock = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
const dayName = (ms: number, now: number) => { const k = (t: number) => new Date(t).toLocaleDateString('en-CA', { timeZone: TZ }); const d = (w?: 'short') => new Date(ms).toLocaleDateString('en-IN', { timeZone: TZ, weekday: w, day: '2-digit', month: 'short' });
  return k(ms) === k(now) ? `Today, ${d()}` : k(ms) === k(now - 864e5) ? `Yesterday, ${d()}` : d('short'); };
const ago = (iso: string, now: number) => { const h = (now - Date.parse(iso)) / 3_600_000; return h < 1 ? `${Math.max(1, Math.round(h * 60))} min ago` : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`; };

type Pics = { urls: Record<string, string>; full: Record<string, string>; code: string; infoOf: (e: Entry, p: Photo) => PhotoInfo };
/** where a card's details come from: the machine, who is looking, and whether the machine sends its log */
export type Source = { machineId: string; who: string | null; connected: boolean };
/** cards that open to their details */
export const opens = (e: Entry) => !!e.span || e.type === 'start' || e.type === 'shutdown' || e.type === 'recipe' || e.type === 'stop' || e.type === 'resume' || e.changes.length > 0;
type LabelOf = (k: string) => string;

export default function RunFeed({ entries, running, now, label, unit, source, ...pics }: { /** oldest first */ entries: Entry[]; running: boolean; now: number; label: LabelOf; unit: LabelOf; source: Source } & Pics) {
  const [f, setF] = useState<FeedFilter>('key'); const [more, setMore] = useState(false); const [hit, setHit] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null); const shownCard = open ? entries.find((e) => e.id === open) : null;
  const box = useRef<HTMLDivElement>(null);
  const list = useMemo(() => [...entries].reverse(), [entries]); const arc = useMemo(() => storyArc(entries), [entries]);
  const groups = useMemo(() => byShiftGroup(filtered(list, f)), [list, f]);
  const shown = more ? groups : groups.slice(0, 10); const cur = shiftOf(now).key;
  // a dot on the bar: make sure its entry is on the page, then bring it to the middle and light it up for a moment
  const go = (id: string) => { if (!filtered(list, f).some((e) => e.id === id)) setF('key'); setMore(true); setHit(id);
    setTimeout(() => box.current?.querySelector(`[data-entry="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60); setTimeout(() => setHit(null), 2600); };
  return <div ref={box} className="space-y-3">
    {arc.length > 1 && <StoryBar arc={arc} running={running} on={hit} go={go} />}
    <FilterBar label="Filter the feed" value={f} onChange={(k) => { setF(k); setMore(false); }} items={FILTERS.map((x) => { const n = filtered(list, x.k).length;
      return [x.k, <>{x.label}<span className="ui-ink-2 ml-1.5 text-xs font-medium tabular-nums">{n}</span></>, !n && x.k !== 'key']; })} />
    {!groups.length && <p className="surface p-3 text-sm text-slate-700">Nothing written in this run yet.</p>}
    {shown.map((g) => <section key={g.key} aria-label={`${g.kind === 'day' ? 'Day' : 'Night'} shift ${dayName(g.from, now)}`}>
      <ShiftHead g={g} now={now} live={running && g.key === cur} />
      <ol className="relative mt-2 space-y-2.5 pl-9">
        <span aria-hidden className="absolute bottom-3 left-[13px] top-3 w-0.5 rounded bg-slate-500/20" />
        {g.e.map((e) => <EntryCard key={e.id} e={e} now={now} hit={hit === e.id} label={label} unit={unit} open={() => setOpen(e.id)} {...pics} />)}
      </ol>
    </section>)}
    {groups.length > shown.length && <button type="button" onClick={() => setMore(true)} className="h-11 w-full rounded-xl text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-300">Show {groups.length - shown.length} earlier shift{groups.length - shown.length > 1 ? 's' : ''}</button>}
    {shownCard && <FeedDetail e={shownCard} title={entryTitle(shownCard)} {...source} label={label} unit={unit} close={() => setOpen(null)}
      photos={photosOf(shownCard).length ? <Photos e={shownCard} list={photosOf(shownCard)} cap={99} {...pics} /> : null} />}
  </div>;
}

const dayOf = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: TZ, day: 'numeric', month: 'short' });
/** "24 Dec · 5:04 AM": the exact moment, for the reader; on the screen the date stands over the time (owner 26-12-2026) */
const moment = (iso: string) => `${dayOf(iso)} · ${clock(iso).toUpperCase()}`;
/** the run in one line, left = start, right = now; the space between two dots follows the hours between them */
function StoryBar({ arc, running, on, go }: { arc: ReturnType<typeof storyArc>; running: boolean; on: string | null; go: (id: string) => void }) {
  const dated = dateShown(arc);
  return <div className="surface overflow-x-auto py-3 [scrollbar-width:thin]" role="group" aria-label="Run story: tap a moment" ref={(el) => { if (el && !el.dataset.end) { el.dataset.end = '1'; el.scrollLeft = el.scrollWidth; } }}>
    <ol className="flex w-max min-w-full items-start px-4">{arc.map((m, i) => { const a = ARC[m.kind]; const off = arc[i - 1]?.kind === 'stop' || arc[i - 1]?.kind === 'shutdown';
      return <li key={m.id} className="flex items-start" style={{ flexGrow: i ? Math.max(0.02, m.gap) : 0 }}>
        {i > 0 && <span aria-hidden className={`pointer-events-none -mx-[22px] mt-[17px] h-1 flex-1 rounded ${off ? 'bg-amber-500/50' : 'bg-emerald-600/50'}`} style={{ minWidth: Math.round(48 + m.gap * 70) }} />}
        <button type="button" onClick={() => go(m.id)} aria-label={`${a.t}${m.n > 1 ? ` ×${m.n}` : ''}, ${moment(m.at)}`} className="press flex w-20 shrink-0 flex-col items-center gap-1 text-center">
          <span className={`relative grid h-9 w-9 place-items-center rounded-full ring-1 ring-inset ${m.bad && m.kind === 'defect' ? RD : a.dot} ${on === m.id ? 'outline outline-2 outline-offset-2 outline-sky-600' : ''}`}><Glyph k={a.ic} className="h-[18px] w-[18px]" />
            {m.n > 1 && <span className="absolute -right-1.5 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full ui-solid px-1 text-[10px] font-bold leading-none">{m.n}</span>}</span>
          <span className="text-[11px] font-semibold leading-tight text-slate-800">{a.t}</span><span className="whitespace-nowrap text-[11px] leading-[1.25] tabular-nums text-slate-600"><span className="block" data-day={dated[i] || undefined}>{dated[i] ? dayOf(m.at) : '—'}</span><span className="block font-medium text-slate-700">{clock(m.at).toUpperCase()}</span></span></button></li>; })}
      {running && <li className="flex items-start" style={{ flexGrow: 0.05 }}><span aria-hidden className="pointer-events-none -ml-[22px] mt-[17px] h-1 min-w-10 flex-1 rounded bg-emerald-600/50" />
        <span className="flex w-10 shrink-0 flex-col items-center gap-1"><span className="grid h-9 w-9 place-items-center"><span className="h-3.5 w-3.5 rounded-full bg-emerald-600 ring-4 ring-emerald-600/25 motion-safe:animate-pulse" /></span><span className="text-[11px] font-semibold leading-tight text-emerald-800">Now</span></span></li>}
    </ol></div>;
}

function ShiftHead({ g, now, live }: { g: ReturnType<typeof byShiftGroup<Entry>>[number]; now: number; live: boolean }) {
  return <header className="rounded-xl bg-slate-500/10 px-3 py-2">
    <p className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-slate-900">{g.kind === 'day' ? '☀' : '☾'} {g.kind === 'day' ? 'Day' : 'Night'} · {dayName(g.from, now)}
      <span className="text-xs font-normal tabular-nums text-slate-600">{SHIFT_HOURS[g.kind]}</span>{live && <span className="ml-auto rounded-full bg-emerald-700 px-2 py-0.5 text-[11px] font-semibold text-white">Now</span>}</p></header>;
}

const Dot = ({ look }: { look: Look }) => <span aria-hidden className={`absolute -left-9 top-2.5 grid h-7 w-7 place-items-center rounded-full ring-1 ring-inset ${look.dot}`} style={{ backgroundClip: 'padding-box' }}><Glyph k={look.ic} className="h-4 w-4" /></span>;

/** every value of a reading, small and in columns; what was changed since the one before is blue, what left the usual range amber */
function Values({ e, label, unit }: { e: Entry; label: LabelOf; unit: LabelOf }) {
  if (!e.params?.length) return null; const moved = new Map([...e.changes, ...(e.crossed ?? [])].map((d) => [d.k, d.out ? 'text-amber-800' : 'text-slate-900']));
  return <dl className="grid grid-cols-3 gap-x-3 gap-y-1 border-t border-slate-500/15 pt-2 text-xs sm:grid-cols-5" aria-label="All values">{e.params.map((p) => (
    <div key={p.k} className="min-w-0"><dt className="truncate text-[11px] leading-tight text-slate-600">{label(p.k)}</dt><dd className={`whitespace-nowrap font-semibold tabular-nums ${moved.get(p.k) ?? 'text-slate-900'}`}>{fmtN(p.v)} <span className="text-[11px] font-normal text-slate-600">{unit(p.k)}</span></dd></div>))}</dl>;
}

/** one parameter moved: name, old → new, by how much; amber when the new value is outside this machine's usual */
function DeltaRow({ d, label, unit, crossed }: { d: Delta; label: LabelOf; unit: LabelOf; crossed?: boolean }) {
  const up = d.to > d.from; const step = Math.abs(d.to - d.from);
  return <li className={`grid grid-cols-[minmax(0,1fr)_auto_3.75rem] items-center gap-x-2 rounded-lg px-2.5 py-1.5 text-[13px] ${d.out ? 'bg-amber-400/15 text-amber-900' : 'bg-slate-500/10 text-slate-800'}`}>
    <span className="min-w-0 font-medium">{label(d.k)}{d.out && <span className="block text-[11px] font-normal">{d.out === 'high' ? 'above' : 'below'} usual {d.band}</span>}</span>
    <span className="tabular-nums">{fmtN(d.from)} → <b className="text-[15px]">{fmtN(d.to)}</b> {unit(d.k)}</span>
    <span className="text-right text-xs font-semibold tabular-nums">{crossed && !step ? '' : `${up ? '▲' : '▼'} ${fmtN(step)}`}</span></li>;
}

const DefectPill = ({ d }: { d: DefectChip }) => <span className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-sm font-semibold ${d.serious ? 'bg-red-500/10 text-red-800 ring-1 ring-inset ring-red-600/30' : 'bg-amber-400/15 text-amber-900'}`}>
  {d.label}{d.n !== null && <span className="tabular-nums">{d.n} pc{d.n === 1 ? '' : 's'}</span>}{!!d.pieces?.length && <span className="text-xs font-medium tabular-nums">no. {d.pieces.join(', ')}</span>}</span>;

/** everything photographed at this moment; a digest: everything of its shift, each once */
const photosOf = (e: Entry) => [...new Map([...e.photos, ...((e.notes ?? []) as Entry[]).flatMap((x) => x.photos)].map((p) => [p.id, p])).values()];

function Photos({ e, list, cap, urls, full, code, infoOf, more }: { e: Entry; list: Photo[]; cap: number; more?: () => void } & Pics) {
  const own = (p: Photo) => [...((e.folded ?? []) as Entry[]), ...((e.notes ?? []) as Entry[])].find((x) => x.photos.includes(p)) ?? e;   // a digest's photo is its reading's
  const altOf = (p: Photo) => `${code} ${isResult(p.kind) ? photoCaption(p) : entryTitle(own(p))} ${clock(p.taken_at)}`;
  const have = list.filter((p) => urls[p.storage_path]); const gallery = have.map((p) => ({ src: urls[p.storage_path], full: full[p.storage_path], path: p.storage_path, alt: altOf(p), info: infoOf(own(p), p) }));   // all of the entry, also behind "Show all"
  return <div>{e.photoLabel && <p className="mb-1 text-xs font-semibold text-slate-700">{e.photoLabel} · {list.length}</p>}
    <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4" data-photo-group>{list.slice(0, cap).map((p) => (
      <Shot key={p.id} p={p}><PhotoView src={urls[p.storage_path]} full={full[p.storage_path]} path={p.storage_path} lazy alt={altOf(p)} info={infoOf(own(p), p)} gallery={gallery} startIndex={have.indexOf(p)} className="block aspect-square w-full" /></Shot>))}</div>
    {list.length > cap && more && <button type="button" onClick={more} className="mt-1 h-9 text-xs font-semibold text-slate-900 underline">Show all {list.length} photos</button>}</div>;
}

function EntryCard({ e, now, hit, label, unit, open, ...pics }: { e: Entry; now: number; hit: boolean; label: LabelOf; unit: LabelOf; open: () => void } & Pics) {
  const k = LOOK[e.type]; const [all, setAll] = useState(false); const cap = e.type === 'result' || all ? 99 : e.type === 'digest' ? 3 : 6; const warn = e.defects?.length || e.events?.length;
  const can = opens(e); const look = e.alert && (e.type === 'episode' || e.type === 'milestone') ? { ...k, dot: RD, tag: 'text-red-800' } : e.type === 'reading' && warn ? { ...k, dot: e.defects?.some((d) => d.serious) ? RD : AM } : e.type === 'reading' && e.changes.length ? { ...k, dot: SK } : k;
  return <li data-entry={e.id} className="relative"><Dot look={look} />
    {/* a tap anywhere on the card opens it; the buttons and photos on it (and what they open) keep their own tap */}
    <div onClick={can ? (ev) => { const t = ev.target as Element; if (ev.currentTarget.contains(t) && !t.closest('button, a, [data-photo-group]')) open(); } : undefined}
      className={`surface space-y-2 p-3 transition-shadow ${can ? 'cursor-pointer' : ''} ${e.type === 'reading' ? '[contain-intrinsic-size:auto_11rem] [content-visibility:auto]' : ''} ${hit ? 'outline outline-2 outline-sky-600' : ''}`}>
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-slate-600"><b className={`text-sm font-semibold ${look.tag}`}>{entryTitle(e)}</b>
        {e.badges?.map((b) => <span key={b.t} className={`rounded px-1.5 py-0.5 font-semibold ${BADGE[b.tone]}`}>{b.t}</span>)}
        {e.recipes?.map((r) => <RecipeBadge key={r} name={r} />)}
        {e.type !== 'digest' && <><span className="tabular-nums">{clock(e.at)}{e.by ? ` · ${e.by}` : ''}</span><span className="ml-auto">{ago(e.at, now)}</span></>}
        {!!e.folded?.length && <span className="ml-auto tabular-nums">{e.folded.length} reading{e.folded.length > 1 ? 's' : ''}{e.photos.length ? ` · ${e.photos.length} photo${e.photos.length > 1 ? 's' : ''}` : ''}</span>}</p>
      {!!warn && <p className="flex flex-wrap gap-1.5">{e.defects?.map((d) => <DefectPill key={d.label} d={d} />)}{e.events?.map((x) => <span key={x} className="rounded-lg bg-amber-400/15 px-2.5 py-1 text-sm font-semibold text-amber-900">{x}</span>)}</p>}
      {e.type === 'recipe' ? <div className="rounded-xl bg-slate-500/10 px-3 py-2 text-sm text-slate-900">{e.lines.map((l, i) => <p key={i} className={i ? '' : 'font-semibold'}>{l.tone === 'quote' ? `“${l.t}”` : l.t}</p>)}</div>
        : e.lines.map((l, i) => <p key={i} className={`text-[15px] leading-snug ${l.tone ? TONE[l.tone] : 'text-slate-800'}`}>{l.tone === 'quote' ? `“${l.t}”` : l.t}</p>)}
      {(e.changes.length > 0 || !!e.crossed?.length) && <ul className="space-y-1">{e.changes.map((c) => <DeltaRow key={c.k} d={c} label={label} unit={unit} />)}{e.crossed?.map((c) => <DeltaRow key={`x${c.k}`} d={c} label={label} unit={unit} crossed />)}</ul>}
      <Values e={e} label={label} unit={unit} />
      {e.plan && (e.plan.go ? <p className="text-xs text-slate-600">Plan: {e.plan.t}</p>
        : <p className="flex items-start gap-2 rounded-xl bg-slate-500/10 px-3 py-2 text-sm text-slate-900"><Glyph k="checklist" className="mt-0.5 h-4 w-4 shrink-0" /><span><b className="block text-[11px] font-semibold uppercase tracking-wide">Plan</b>{e.plan.t}</span></p>)}
      {!!e.plc?.length && <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-600" aria-label="Machine times">{e.plc.map((p) => <span key={p.t + p.at} className="whitespace-nowrap">{p.t} <b className="font-semibold tabular-nums text-slate-800">{clock(p.at)}</b></span>)}</p>}
      {e.photos.length > 0 && <Photos e={e} list={e.photos} cap={cap} more={() => setAll(true)} {...pics} />}
      {can && <button type="button" onClick={open} aria-label={`${entryTitle(e)}: details`} className="press -my-1 flex h-11 w-full items-center justify-end text-xs font-semibold text-slate-700">Details ›</button>}
    </div></li>;
}

/** what the viewer's Info panel says about a photo of the feed: the moment it belongs to, from what the page already holds */
export function shotInfo(e: Entry, p: Photo, at: { code: string; batch: string | null; who: Record<string, string>; label: LabelOf; unit: LabelOf }): PhotoInfo {
  const quote = e.lines.find((l) => l.tone === 'quote');
  return { title: isResult(p.kind) ? photoCaption(p) : e.photoLabel ?? entryTitle(e), process: entryTitle(e), at: p.taken_at,
    by: (p.created_by ? at.who[p.created_by] : null) ?? e.by, machine: at.code, batch: at.batch, note: quote?.t ?? null,
    details: [...(e.defects ?? []).map((d) => ({ k: d.label, v: [d.n !== null ? `${d.n} pc${d.n === 1 ? '' : 's'}` : 'seen', d.pieces?.length ? `no. ${d.pieces.join(', ')}` : ''].filter(Boolean).join(' · ') })),
      ...(e.events ?? []).map((x) => ({ k: 'Event', v: x })),
      ...(e.params ?? []).map((x) => ({ k: at.label(x.k), v: `${fmtN(x.v)} ${at.unit(x.k)}`.trim() })),
      ...(e.badges ?? []).map((b) => ({ k: 'Result', v: b.t })),
      // a step, a test, a stop: its own words (stage name and signer, leak rate, reason)
      ...(e.type === 'reading' || e.type === 'defect' ? [] : e.lines.filter((l) => l !== quote).map((l) => ({ k: 'Note', v: l.t })))] };
}

/** a result photo with its side under it (Growth side, Seed side, Sheet); any other photo as it is */
export function Shot({ p, children }: { p: { kind: string }; children: React.ReactNode }) {
  return isResult(p.kind) ? <figure className="min-w-0">{children}<figcaption className="text-center text-[11px] text-slate-600">{photoCaption({ kind: p.kind })}</figcaption></figure> : <>{children}</>;
}
