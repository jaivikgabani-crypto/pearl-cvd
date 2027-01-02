'use client';
// The Run Feed of a machine's run (owner 24-12-2026, redone 31-12-2026): filter chips, then the run shift by shift, newest first. Every
// human reading is its own card with only its own photos; the log adds milestones and high-signal events. All rules live in
// lib/runFeed.ts and lib/runSignal.ts; this file only draws. The same cards make the stream of the Run Timeline (RunTimeline.tsx).
import FilterBar from '@/components/ui/FilterBar';
import { useMemo, useState } from 'react';
import { Glyph } from '@/components/Icon';
import FeedDetail, { RecipeBadge } from './FeedDetail';
import PhotoView from '@/components/PhotoView';
import { SHIFT_HOURS } from '@/lib/shift';
import { isResult, photoCaption } from '@/lib/thumbs';
import { fmtN } from '@/lib/runInsight';
import { byShiftGroup, type Delta, type DefectChip, type EType, type FeedEntry, type FeedFilter, filtered, FILTERS, metricText, paramChips, shiftOf } from '@/lib/runFeed';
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
  milestone: { t: 'Machine', ic: 'start', dot: EM, tag: 'text-slate-900' }, episode: { t: 'Change', ic: 'pre', dot: SK, tag: 'text-slate-900' }, load: { t: 'Loading', ic: 'checklist', dot: SK, tag: 'text-slate-900' } };
export const entryTitle = (e: Pick<Entry, 'type' | 'tag'>) => e.tag ?? LOOK[e.type].t;
const BADGE = { green: 'bg-emerald-500/10 text-emerald-800', red: 'bg-red-500/10 text-red-800', violet: 'bg-violet-500/10 text-violet-900', amber: 'bg-amber-400/15 text-amber-900' } as const;
const TONE = { red: 'font-semibold text-red-800', amber: 'text-amber-800', sky: 'font-semibold text-slate-900', quote: 'text-slate-900' } as const;
const TZ = 'Asia/Kolkata';
const clock = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dayOf = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: TZ, day: 'numeric', month: 'short' });
const dayName = (ms: number, now: number) => { const k = (t: number) => new Date(t).toLocaleDateString('en-CA', { timeZone: TZ }); const d = (w?: 'short') => new Date(ms).toLocaleDateString('en-IN', { timeZone: TZ, weekday: w, day: '2-digit', month: 'short' });
  return k(ms) === k(now) ? `Today, ${d()}` : k(ms) === k(now - 864e5) ? `Yesterday, ${d()}` : d('short'); };

type Pics = { urls: Record<string, string>; full: Record<string, string>; code: string; infoOf: (e: Entry, p: Photo) => PhotoInfo };
/** where a card's details come from: the machine, who is looking, and whether the machine sends its log */
export type Source = { machineId: string; who: string | null; connected: boolean };
/** cards that open to their details */
export const opens = (e: Entry) => e.type !== 'reading' && (!!e.span || e.type === 'start' || e.type === 'shutdown' || e.type === 'recipe' || e.type === 'stop' || e.type === 'resume' || e.changes.length > 0);
type LabelOf = (k: string) => string;

export default function RunFeed({ entries, running, now, label, unit, source, ...pics }: { /** oldest first */ entries: Entry[]; running: boolean; now: number; label: LabelOf; unit: LabelOf; source: Source } & Pics) {
  const [f, setF] = useState<FeedFilter>('all'); const [more, setMore] = useState(false);
  const [open, setOpen] = useState<string | null>(null); const shownCard = open ? entries.find((e) => e.id === open) : null;
  const list = useMemo(() => [...entries].reverse(), [entries]);
  const groups = useMemo(() => byShiftGroup(filtered(list, f)), [list, f]);
  const shown = more ? groups : groups.slice(0, 10); const cur = shiftOf(now).key;
  return <div className="space-y-3">
    <FilterBar label="Filter the feed" value={f} onChange={(k) => { setF(k); setMore(false); }} items={FILTERS.map((x) => [x.k, x.label, x.k !== 'all' && !filtered(list, x.k).length])} />
    {!groups.length && <p className="surface p-3 text-sm text-slate-700">Nothing written in this run yet.</p>}
    {shown.map((g) => <section key={g.key} aria-label={`${g.kind === 'day' ? 'Day' : 'Night'} shift ${dayName(g.from, now)}`}>
      <ShiftHead g={g} now={now} live={running && g.key === cur} />
      <ol className="relative mt-2 space-y-2.5 pl-9">
        <span aria-hidden className="absolute bottom-3 left-[13px] top-3 w-0.5 rounded bg-slate-500/20" />
        {g.e.map((e) => <EntryCard key={e.id} e={e} label={label} unit={unit} open={() => setOpen(e.id)} {...pics} />)}
      </ol>
    </section>)}
    {groups.length > shown.length && <button type="button" onClick={() => setMore(true)} className="h-11 w-full rounded-xl text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-300">Show {groups.length - shown.length} earlier shift{groups.length - shown.length > 1 ? 's' : ''}</button>}
    {shownCard && <FeedDetail e={shownCard} title={entryTitle(shownCard)} {...source} label={label} unit={unit} close={() => setOpen(null)}
      photos={shownCard.photos.length ? <Photos e={shownCard} {...pics} /> : null} />}
  </div>;
}

function ShiftHead({ g, now, live }: { g: ReturnType<typeof byShiftGroup<Entry>>[number]; now: number; live: boolean }) {
  return <header className="rounded-xl bg-slate-500/10 px-3 py-2">
    <p className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-slate-900">{g.kind === 'day' ? '☀' : '☾'} {g.kind === 'day' ? 'Day' : 'Night'} · {dayName(g.from, now)}
      <span className="text-xs font-normal tabular-nums text-slate-600">{SHIFT_HOURS[g.kind]}</span>{live && <span className="ml-auto rounded-full bg-emerald-700 px-2 py-0.5 text-[11px] font-semibold text-white">Now</span>}</p></header>;
}

const Dot = ({ look }: { look: Look }) => <span aria-hidden className={`absolute -left-9 top-2.5 grid h-7 w-7 place-items-center rounded-full ring-1 ring-inset ${look.dot}`} style={{ backgroundClip: 'padding-box' }}><Glyph k={look.ic} className="h-4 w-4" /></span>;

/** one parameter moved: name, old → new, by how much; amber when the new value is outside this machine's usual */
function DeltaRow({ d, label, unit, crossed }: { d: Delta; label: LabelOf; unit: LabelOf; crossed?: boolean }) {
  const up = d.to > d.from; const step = Math.abs(d.to - d.from);
  return <li className={`grid grid-cols-[minmax(0,1fr)_auto_3.75rem] items-center gap-x-2 rounded-lg px-2.5 py-1.5 text-[13px] ${d.out ? 'bg-amber-400/15 text-amber-900' : 'bg-slate-500/10 text-slate-800'}`}>
    <span className="min-w-0 font-medium">{label(d.k)}{d.out && <span className="block text-[11px] font-normal">{d.out === 'high' ? 'above' : 'below'} usual {d.band}</span>}</span>
    <span className="tabular-nums">{fmtN(d.from)} → <b className="text-[15px]">{fmtN(d.to)}</b> {unit(d.k)}</span>
    <span className="text-right text-xs font-semibold tabular-nums">{crossed && !step ? '' : `${up ? '▲' : '▼'} ${fmtN(step)}`}</span></li>;
}

const DefectPill = ({ d }: { d: DefectChip }) => <span className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-sm font-semibold ${d.serious ? 'bg-red-500/10 text-red-800 ring-1 ring-inset ring-red-600/30' : 'bg-amber-400/15 text-amber-900'}`}>
  {d.label}{d.n !== null && <span className="tabular-nums">{d.n} pc{d.n === 1 ? '' : 's'}</span>}{!!d.pieces?.length && <span className="text-xs font-medium tabular-nums">pos {d.pieces.join(', ')}</span>}</span>;

/** the card's own photos, oldest first. A reading's photos carry no name (owner 02-01-2027: the order taken does not say what they show) */
export function shotsOf(e: Entry): { p: Photo; name: string | null }[] {
  const list = [...e.photos].sort((a, b) => a.taken_at.localeCompare(b.taken_at));
  return list.map((p) => ({ p, name: isResult(p.kind) ? photoCaption(p) : p.kind === 'reading' ? null : p.kind === 'defect' ? 'Defect' : p.kind === 'plotting' ? 'Holder loaded' : e.photoLabel ?? entryTitle(e) }));
}

function Photos({ e, urls, full, code, infoOf }: { e: Entry } & Pics) {
  const shots = shotsOf(e); const altOf = (s: { p: Photo; name: string | null }) => `${code} ${entryTitle(e)} ${s.name ?? `photo ${shots.findIndex((x) => x.p === s.p) + 1}`} ${clock(s.p.taken_at)}`;
  const have = shots.filter((s) => urls[s.p.storage_path]);
  // this card's photos only: the viewer and Share never reach into another moment
  const gallery = have.map((s) => ({ src: urls[s.p.storage_path], full: full[s.p.storage_path], path: s.p.storage_path, alt: altOf(s), info: infoOf(e, s.p) }));
  return <div className={`grid gap-1.5 ${shots.length === 4 ? 'grid-cols-4' : 'grid-cols-3 sm:grid-cols-4'}`} data-photo-group>{shots.map((s) => (
    <figure key={s.p.id} className="min-w-0"><PhotoView src={urls[s.p.storage_path]} full={full[s.p.storage_path]} path={s.p.storage_path} lazy alt={altOf(s)} info={infoOf(e, s.p)} gallery={gallery} startIndex={have.indexOf(s)} className="block aspect-square w-full" />
      {s.name && <figcaption className="truncate text-center text-[11px] text-slate-600">{s.name}</figcaption>}</figure>))}</div>;
}

/** everything typed in the reading, the ones that moved since the reading before marked. A locked Owner's readings come without gases already */
function Params({ e, label, unit }: { e: Entry; label: LabelOf; unit: LabelOf }) {
  const moved = new Set([...e.changes, ...(e.crossed ?? [])].map((c) => c.k)); for (const m of e.metrics ?? []) if (m.d !== null) moved.add(m.k);
  return <ul aria-label="All values" className="flex flex-wrap gap-1">{paramChips(e.params!, label, unit).map((c) => { const on = c.keys.some((k) => moved.has(k)); return <li key={c.keys[0]} data-changed={on ? '' : undefined}
    className={`rounded px-1.5 py-0.5 text-xs tabular-nums ${on ? 'bg-amber-400/15 font-semibold text-amber-900' : 'bg-slate-500/10 text-slate-700'}`}>{c.text}</li>; })}</ul>;
}

/** a reading's word about itself */
function Status({ e }: { e: Entry }) {
  if (e.defects?.length || e.events?.length) return null;   // the chips say it
  const t = e.crossed?.length ? ['Outside usual', 'bg-amber-400/15 text-amber-900'] : e.lines.length ? ['Note', 'bg-slate-500/10 text-slate-800'] : ['All OK', 'bg-emerald-500/10 text-emerald-800'];
  return <span data-status className={`rounded px-1.5 py-0.5 font-semibold ${t[1]}`}>{t[0]}</span>;
}

export function EntryCard({ e, label, unit, open, dated, ...pics }: { e: Entry; label: LabelOf; unit: LabelOf; open?: () => void; /** the date too (the timeline) */ dated?: boolean } & Pics) {
  const k = LOOK[e.type]; const warn = e.defects?.length || e.events?.length; const reading = e.type === 'reading';
  const can = !!open && opens(e); const look = e.alert && (e.type === 'episode' || e.type === 'milestone') ? { ...k, dot: RD, tag: 'text-red-800' } : reading && warn ? { ...k, dot: e.defects?.some((d) => d.serious) ? RD : AM } : reading && e.changes.length ? { ...k, dot: SK } : k;
  const time = <b className="text-sm font-semibold tabular-nums text-slate-900">{dated ? `${dayOf(e.at)} · ` : ''}{clock(e.at)}</b>;
  return <li data-entry={e.id} data-type={e.type} className="relative"><Dot look={look} />
    {/* a tap anywhere on the card opens it; the buttons and photos on it (and what they open) keep their own tap */}
    <div onClick={can ? (ev) => { const t = ev.target as Element; if (ev.currentTarget.contains(t) && !t.closest('button, a, [data-photo-group]')) open(); } : undefined}
      className={`surface space-y-2 p-3 ${can ? 'cursor-pointer' : ''} [contain-intrinsic-size:auto_11rem] [content-visibility:auto]`}>
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-slate-600">
        {reading ? <>{time}{e.by && <span className="text-sm text-slate-800">{e.by}</span>}{dated && <span className="text-sm text-slate-800">· Reading</span>}<Status e={e} /></> : <><b className={`text-sm font-semibold ${look.tag}`}>{entryTitle(e)}</b></>}
        {e.badges?.map((b) => <span key={b.t} className={`rounded px-1.5 py-0.5 font-semibold ${BADGE[b.tone]}`}>{b.t}</span>)}
        {e.recipes?.map((r) => <RecipeBadge key={r} name={r} />)}
        {!reading && <span className="tabular-nums">{dated ? `${dayOf(e.at)} · ` : ''}{clock(e.at)}{e.by ? ` · ${e.by}` : ''}</span>}</p>
      {!!e.metrics?.length && <p aria-label="Values" className="text-[15px] font-semibold tabular-nums text-slate-900">{e.metrics.map(metricText).join(' · ')}</p>}
      {reading && !!e.params?.length && <Params e={e} label={label} unit={unit} />}
      {!!warn && <p className="flex flex-wrap gap-1.5">{e.defects?.map((d) => <DefectPill key={d.label} d={d} />)}{e.events?.map((x) => <span key={x} className="rounded-lg bg-amber-400/15 px-2.5 py-1 text-sm font-semibold text-amber-900">{x}</span>)}</p>}
      {e.type === 'recipe' ? <div className="rounded-xl bg-slate-500/10 px-3 py-2 text-sm text-slate-900">{e.lines.map((l, i) => <p key={i} className={i ? '' : 'font-semibold'}>{l.tone === 'quote' ? `“${l.t}”` : l.t}</p>)}</div>
        : e.lines.map((l, i) => <p key={i} className={`text-[15px] leading-snug ${l.tone ? TONE[l.tone] : 'text-slate-800'}`}>{l.tone === 'quote' ? `“${l.t}”` : l.t}</p>)}
      {(e.changes.length > 0 || !!e.crossed?.length) && <ul className="space-y-1">{e.changes.map((c) => <DeltaRow key={c.k} d={c} label={label} unit={unit} />)}{e.crossed?.map((c) => <DeltaRow key={`x${c.k}`} d={c} label={label} unit={unit} crossed />)}</ul>}
      {e.plan && (e.plan.go ? <p className="text-xs text-slate-600">Plan: {e.plan.t}</p>
        : <p className="flex items-start gap-2 rounded-xl bg-slate-500/10 px-3 py-2 text-sm text-slate-900"><Glyph k="checklist" className="mt-0.5 h-4 w-4 shrink-0" /><span><b className="block text-[11px] font-semibold uppercase tracking-wide">Plan</b>{e.plan.t}</span></p>)}
      {!!e.plc?.length && <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-600" aria-label="Machine times">{e.plc.map((p) => <span key={p.t + p.at} className="whitespace-nowrap">{p.t} <b className="font-semibold tabular-nums text-slate-800">{clock(p.at)}</b></span>)}</p>}
      {e.photos.length > 0 && <Photos e={e} {...pics} />}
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
