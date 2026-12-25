'use client';
// The Run Feed of a machine's run (owner 24-12-2026): the story bar on top (tap a dot → that moment), filter chips, then the run shift by
// shift on one rail: what changed, what was found, what is planned. Readings with nothing to look at are folded into one strip.
// All rules live in lib/runFeed.ts; this file only draws.
import { useMemo, useRef, useState } from 'react';
import { Glyph } from '@/components/Icon';
import PhotoView from '@/components/PhotoView';
import { SHIFT_HOURS } from '@/lib/shift';
import { isResult, photoCaption } from '@/lib/thumbs';
import { fmtN } from '@/lib/runInsight';
import { type ArcKind, byShiftGroup, type Delta, type DefectChip, type EType, type FeedEntry, type FeedFilter, filterCount, FILTERS, inFilter, shiftOf, shiftSummary, span, storyArc, withStrips } from '@/lib/runFeed';
import type { Photo } from '@/lib/runData';

export type Entry = FeedEntry<Photo>;
type Look = { t: string; ic: string; dot: string; tag: string };
const EM = 'bg-emerald-50 text-emerald-700 ring-emerald-600/25', AM = 'bg-amber-50 text-amber-800 ring-amber-600/30', RD = 'bg-red-50 text-red-700 ring-red-600/30',
  SK = 'bg-sky-50 text-sky-700 ring-sky-600/25', VI = 'bg-violet-50 text-violet-700 ring-violet-600/25', SL = 'bg-slate-100 text-slate-600 ring-slate-500/25';
const LOOK: Record<EType, Look> = {
  reading: { t: 'Reading', ic: 'reading', dot: SL, tag: 'text-slate-700' }, defect: { t: 'Defect report', ic: 'defect', dot: RD, tag: 'text-red-800' }, start: { t: 'Start', ic: 'start', dot: EM, tag: 'text-emerald-800' },
  shutdown: { t: 'Shut down', ic: 'end', dot: AM, tag: 'text-amber-900' }, recipe: { t: 'Recipe', ic: 'pre', dot: SK, tag: 'text-sky-900' }, leak: { t: 'Leak test', ic: 'gap', dot: VI, tag: 'text-violet-900' },
  heat: { t: 'PE15', ic: 'heat', dot: AM, tag: 'text-amber-900' }, stage: { t: 'Chamber prep', ic: 'checklist', dot: SK, tag: 'text-sky-900' }, stop: { t: 'Methane stop', ic: 'idle', dot: AM, tag: 'text-amber-900' },
  resume: { t: 'Resume', ic: 'start', dot: EM, tag: 'text-emerald-800' }, result: { t: 'Cycle result', ic: 'result', dot: SK, tag: 'text-sky-900' }, clean: { t: 'Cleaning', ic: 'back', dot: EM, tag: 'text-emerald-800' },
  edit: { t: 'Admin edit', ic: 'override', dot: VI, tag: 'text-violet-900' } };
export const entryTitle = (e: Pick<Entry, 'type' | 'tag'>) => e.tag ?? LOOK[e.type].t;
const ARC: Record<ArcKind, { t: string; ic: string; dot: string }> = { start: { t: 'Start', ic: 'start', dot: EM }, defect: { t: 'Defect', ic: 'defect', dot: AM }, change: { t: 'Changed', ic: 'pre', dot: SK }, recipe: { t: 'Recipe', ic: 'pre', dot: SK },
  plan: { t: 'Plan', ic: 'checklist', dot: SK }, stop: { t: 'Stop', ic: 'idle', dot: RD }, resume: { t: 'Resume', ic: 'start', dot: EM }, leak: { t: 'Leak fail', ic: 'gap', dot: RD }, escalation: { t: 'Escalation', ic: 'maintenance', dot: AM },
  heat: { t: 'PE15', ic: 'heat', dot: AM }, shutdown: { t: 'Shut down', ic: 'end', dot: AM }, result: { t: 'Result', ic: 'result', dot: SK } };
const BADGE = { green: 'bg-emerald-500/10 text-emerald-800', red: 'bg-red-500/10 text-red-800', violet: 'bg-violet-500/10 text-violet-900', amber: 'bg-amber-400/15 text-amber-900' } as const;
const TONE = { red: 'font-semibold text-red-800', amber: 'text-amber-800', sky: 'font-semibold text-sky-800', quote: 'text-slate-900' } as const;
const TZ = 'Asia/Kolkata';
const clock = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
const dayName = (ms: number, now: number) => { const k = (t: number) => new Date(t).toLocaleDateString('en-CA', { timeZone: TZ }); const d = (w?: 'short') => new Date(ms).toLocaleDateString('en-IN', { timeZone: TZ, weekday: w, day: '2-digit', month: 'short' });
  return k(ms) === k(now) ? `Today, ${d()}` : k(ms) === k(now - 864e5) ? `Yesterday, ${d()}` : d('short'); };
const fromTo = (a: string, b: string) => { const x = clock(a), y = clock(b); return `${x.slice(-2) === y.slice(-2) ? x.slice(0, -3) : x} → ${y}`; };
const ago = (iso: string, now: number) => { const h = (now - Date.parse(iso)) / 3_600_000; return h < 1 ? `${Math.max(1, Math.round(h * 60))} min ago` : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`; };

type Pics = { urls: Record<string, string>; full: Record<string, string>; code: string };
type LabelOf = (k: string) => string;

export default function RunFeed({ entries, running, now, label, unit, ...pics }: { /** oldest first */ entries: Entry[]; running: boolean; now: number; label: LabelOf; unit: LabelOf } & Pics) {
  const [f, setF] = useState<FeedFilter>('highlights'); const [more, setMore] = useState(false); const [hit, setHit] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const list = useMemo(() => [...entries].reverse(), [entries]); const arc = useMemo(() => storyArc(entries), [entries]);
  const groups = useMemo(() => byShiftGroup(list.filter((e) => inFilter(e, f))), [list, f]);
  const shown = more ? groups : groups.slice(0, 4); const cur = shiftOf(now).key;
  // a dot on the bar: make sure its entry is on the page, then bring it to the middle and light it up for a moment
  const go = (id: string) => { if (!entries.some((e) => e.id === id && inFilter(e, f))) setF('highlights'); setMore(true); setHit(id);
    setTimeout(() => box.current?.querySelector(`[data-entry="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60); setTimeout(() => setHit(null), 2600); };
  return <div ref={box} className="space-y-3">
    {arc.length > 1 && <StoryBar arc={arc} running={running} on={hit} go={go} />}
    <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 py-0.5 [scrollbar-width:none]" role="group" aria-label="Filter the feed">
      {FILTERS.map((x) => { const n = filterCount(list, x.k); return <button key={x.k} type="button" aria-pressed={f === x.k} disabled={!n && x.k !== 'all' && x.k !== 'highlights'} onClick={() => { setF(x.k); setMore(false); }}
        className={`flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold ring-1 ring-inset ${f === x.k ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-300'} disabled:opacity-60`}>
        {x.label}<span className={`text-xs font-medium tabular-nums ${f === x.k ? 'text-white' : 'text-slate-600'}`}>{n}</span></button>; })}
    </div>
    {!groups.length && <p className="surface p-3 text-sm text-slate-700">Nothing written in this run yet.</p>}
    {shown.map((g) => <section key={g.key} aria-label={`${g.kind === 'day' ? 'Day' : 'Night'} shift ${dayName(g.from, now)}`}>
      <ShiftHead g={g} all={list.filter((e) => shiftOf(e.at).key === g.key)} now={now} live={running && g.key === cur} />
      <ol className="relative mt-2 space-y-2.5 pl-9">
        <span aria-hidden className="absolute bottom-3 left-[13px] top-3 w-0.5 rounded bg-slate-500/20" />
        {(f === 'highlights' ? withStrips(g.e) : g.e.map((e) => (e.quiet ? { strip: [e], id: `one-${e.id}` } : e))).map((e) => 'strip' in e
          ? <Strip key={e.id} list={e.strip} open={f === 'photos'} label={label} unit={unit} {...pics} />
          : <EntryCard key={e.id} e={e} now={now} hit={hit === e.id} label={label} unit={unit} {...pics} />)}
      </ol>
    </section>)}
    {groups.length > shown.length && <button type="button" onClick={() => setMore(true)} className="h-11 w-full rounded-xl text-sm font-semibold text-sky-700 ring-1 ring-inset ring-slate-300">Show {groups.length - shown.length} earlier shift{groups.length - shown.length > 1 ? 's' : ''}</button>}
  </div>;
}

/** "24 Dec · 5:04 AM" (owner 25-12-2026: the exact moment under every dot, was the date only) */
const moment = (iso: string) => `${new Date(iso).toLocaleString('en-IN', { timeZone: TZ, day: 'numeric', month: 'short' })} · ${clock(iso).toUpperCase()}`;
/** the run in one line, left = start, right = now; the space between two dots follows the hours between them */
function StoryBar({ arc, running, on, go }: { arc: ReturnType<typeof storyArc>; running: boolean; on: string | null; go: (id: string) => void }) {
  return <div className="surface overflow-x-auto px-3 py-3 [scrollbar-width:thin]" role="group" aria-label="Run story: tap a moment" ref={(el) => { if (el && !el.dataset.end) { el.dataset.end = '1'; el.scrollLeft = el.scrollWidth; } }}>
    <ol className="flex min-w-full items-start">{arc.map((m, i) => { const a = ARC[m.kind]; const off = arc[i - 1]?.kind === 'stop' || arc[i - 1]?.kind === 'shutdown';
      return <li key={m.id} className="flex items-start" style={{ flexGrow: i ? Math.max(0.02, m.gap) : 0 }}>
        {i > 0 && <span aria-hidden className={`pointer-events-none -mx-5 mt-[17px] h-1 flex-1 rounded ${off ? 'bg-amber-500/50' : 'bg-emerald-600/50'}`} style={{ minWidth: Math.round(46 + m.gap * 70) }} />}
        <button type="button" onClick={() => go(m.id)} aria-label={`${a.t}${m.n > 1 ? ` ×${m.n}` : ''}, ${moment(m.at)}`} className="press flex w-[94px] shrink-0 flex-col items-center gap-1 text-center">
          <span className={`relative grid h-9 w-9 place-items-center rounded-full ring-1 ring-inset ${m.bad && m.kind === 'defect' ? RD : a.dot} ${on === m.id ? 'outline outline-2 outline-offset-2 outline-sky-600' : ''}`}><Glyph k={a.ic} className="h-[18px] w-[18px]" />
            {m.n > 1 && <span className="absolute -right-1.5 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-slate-900 px-1 text-[10px] font-bold leading-none text-white">{m.n}</span>}</span>
          <span className="text-[11px] font-semibold leading-tight text-slate-800">{a.t}</span><span className="whitespace-nowrap text-[11px] leading-none tabular-nums text-slate-600">{moment(m.at)}</span></button></li>; })}
      {running && <li className="flex items-start" style={{ flexGrow: 0.05 }}><span aria-hidden className="pointer-events-none -ml-5 mt-[17px] h-1 min-w-8 flex-1 rounded bg-emerald-600/50" />
        <span className="flex w-10 shrink-0 flex-col items-center gap-1"><span className="grid h-9 w-9 place-items-center"><span className="h-3.5 w-3.5 rounded-full bg-emerald-600 ring-4 ring-emerald-600/25 motion-safe:animate-pulse" /></span><span className="text-[11px] font-semibold leading-tight text-emerald-800">Now</span></span></li>}
    </ol></div>;
}

function ShiftHead({ g, all, now, live }: { g: ReturnType<typeof byShiftGroup<Entry>>[number]; all: Entry[]; now: number; live: boolean }) {
  const s = shiftSummary(all); const pill = 'rounded-md px-1.5 py-0.5 font-medium tabular-nums';
  return <header className="rounded-xl bg-slate-500/10 px-3 py-2">
    <p className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-slate-900">{g.kind === 'day' ? '☀' : '☾'} {g.kind === 'day' ? 'Day' : 'Night'} · {dayName(g.from, now)}
      <span className="text-xs font-normal tabular-nums text-slate-600">{SHIFT_HOURS[g.kind]}</span>{live && <span className="ml-auto rounded-full bg-emerald-700 px-2 py-0.5 text-[11px] font-semibold text-white">Now</span>}</p>
    <p className="mt-1 flex flex-wrap items-center gap-1 text-xs text-slate-700">
      {s.readings > 0 && <span className={`${pill} bg-white`}>{s.readings} reading{s.readings > 1 ? 's' : ''}</span>}{s.temp && <span className={`${pill} bg-white`}>{s.temp} °C</span>}
      {s.changes > 0 && <span className={`${pill} bg-sky-500/10 text-sky-900`}>{s.changes} change{s.changes > 1 ? 's' : ''}</span>}
      {s.stops > 0 && <span className={`${pill} bg-red-500/10 text-red-800`}>{s.stops} stop{s.stops > 1 ? 's' : ''}</span>}
      {s.defects.slice(0, 3).map((d) => <span key={d.label} className={`${pill} ${d.serious ? 'bg-red-500/10 text-red-800' : 'bg-amber-400/15 text-amber-900'}`}>{d.label}{d.n ? ` ${d.n}` : ''}</span>)}
      {s.people.length > 0 && <span className="text-slate-600">{s.people.slice(0, 3).join(', ')}{s.people.length > 3 ? ` +${s.people.length - 3}` : ''}</span>}</p></header>;
}

const Dot = ({ look }: { look: Look }) => <span aria-hidden className={`absolute -left-9 top-2.5 grid h-7 w-7 place-items-center rounded-full ring-1 ring-inset ${look.dot}`} style={{ backgroundClip: 'padding-box' }}><Glyph k={look.ic} className="h-4 w-4" /></span>;

/** quiet readings of a shift in one line; a tap opens them. Small trims (≤ 10 %) are counted on the line and named inside */
function Strip({ list, open: start, label, unit, urls, full, code }: { list: Entry[]; open?: boolean; label: LabelOf; unit: LabelOf } & Pics) {
  const [open, setOpen] = useState(!!start); const a = list.at(-1)!, b = list[0]; const n = list.length; const ph = list.reduce((x, e) => x + e.photos.length, 0);
  const trims = list.reduce((x, e) => x + e.changes.length, 0); const temp = span(list.map((e) => e.vals?.temp)), pw = span(list.map((e) => e.vals?.power));
  return <li className="relative" data-entry={n === 1 ? b.id : undefined}><span aria-hidden className="absolute -left-[26px] top-[15px] h-2 w-2 rounded-full bg-emerald-600 ring-4 ring-emerald-600/15" />
    <button type="button" onClick={() => setOpen((x) => !x)} aria-expanded={open} className="press flex min-h-10 w-full items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[13px] text-slate-700 ring-1 ring-inset ring-slate-500/15">
      <span className="min-w-0 flex-1"><b className="font-semibold text-slate-900">{n > 1 ? `${n} steady readings` : 'Steady reading'}</b> <span className="whitespace-nowrap tabular-nums">{n > 1 ? fromTo(a.at, b.at) : clock(b.at)}</span>
        <span className="block text-xs tabular-nums text-slate-600">{[n === 1 ? b.by : null, temp && `${temp} °C`, pw && `${pw} W`, trims ? `${trims} small change${trims > 1 ? 's' : ''}` : null, ph ? `${ph} photo${ph > 1 ? 's' : ''}` : null].filter(Boolean).join(' · ') || 'nothing written'}</span></span>
      <span aria-hidden className={`text-slate-500 transition-transform ${open ? 'rotate-90' : ''}`}>›</span></button>
    {open && <ul className="mt-1 divide-y divide-slate-500/10 px-3">{list.map((e) => <li key={e.id} className="flex items-center gap-2 py-1.5 text-xs text-slate-700">
      <span className="min-w-0 flex-1"><b className="font-semibold tabular-nums text-slate-900">{clock(e.at)}</b>{e.by ? ` · ${e.by}` : ''}<span className="block tabular-nums text-slate-600">{[e.vals?.temp != null ? `${fmtN(e.vals.temp)} °C` : null, e.vals?.power != null ? `${fmtN(e.vals.power)} W` : null, e.changes.length ? null : 'Okay'].filter(Boolean).join(' · ')}</span>
        {e.changes.length > 0 && <span className="block tabular-nums text-sky-800">{e.changes.map((d) => `${label(d.k)} ${fmtN(d.from)} → ${fmtN(d.to)} ${unit(d.k)}`.trim()).join(' · ')}</span>}</span>
      {e.photos.length > 0 && <span className="flex gap-1" data-photo-group>{e.photos.slice(0, 3).map((p) => <PhotoView key={p.id} src={urls[p.storage_path]} full={full[p.storage_path]} path={p.storage_path} lazy alt={`${code} reading ${clock(e.at)}`} className="block h-11 w-11" />)}</span>}</li>)}</ul>}
  </li>;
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

function EntryCard({ e, now, hit, label, unit, urls, full, code }: { e: Entry; now: number; hit: boolean; label: LabelOf; unit: LabelOf } & Pics) {
  const k = LOOK[e.type]; const [all, setAll] = useState(false); const cap = e.type === 'result' || all ? 99 : 6; const warn = e.defects?.length || e.events?.length;
  const look = e.type === 'reading' && warn ? { ...k, dot: e.defects?.some((d) => d.serious) ? RD : AM } : e.type === 'reading' && e.changes.length ? { ...k, dot: SK } : k;
  return <li data-entry={e.id} className="relative"><Dot look={look} />
    <div className={`surface space-y-2 p-3 transition-shadow ${hit ? 'outline outline-2 outline-sky-600' : ''}`}>
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-slate-600"><b className={`text-sm font-semibold ${k.tag}`}>{entryTitle(e)}</b>
        {e.badges?.map((b) => <span key={b.t} className={`rounded px-1.5 py-0.5 font-semibold ${BADGE[b.tone]}`}>{b.t}</span>)}
        <span className="tabular-nums">{clock(e.at)}{e.by ? ` · ${e.by}` : ''}</span><span className="ml-auto">{ago(e.at, now)}</span></p>
      {!!warn && <p className="flex flex-wrap gap-1.5">{e.defects?.map((d) => <DefectPill key={d.label} d={d} />)}{e.events?.map((x) => <span key={x} className="rounded-lg bg-amber-400/15 px-2.5 py-1 text-sm font-semibold text-amber-900">{x}</span>)}</p>}
      {e.type === 'recipe' ? <div className="rounded-xl bg-sky-500/10 px-3 py-2 text-sm text-sky-900">{e.lines.map((l, i) => <p key={i} className={i ? '' : 'font-semibold'}>{l.tone === 'quote' ? `“${l.t}”` : l.t}</p>)}</div>
        : e.lines.map((l, i) => <p key={i} className={`text-[15px] leading-snug ${l.tone ? TONE[l.tone] : 'text-slate-800'}`}>{l.tone === 'quote' ? `“${l.t}”` : l.t}</p>)}
      {(e.changes.length > 0 || !!e.crossed?.length) && <ul className="space-y-1">{e.changes.map((c) => <DeltaRow key={c.k} d={c} label={label} unit={unit} />)}{e.crossed?.map((c) => <DeltaRow key={`x${c.k}`} d={c} label={label} unit={unit} crossed />)}</ul>}
      {e.plan && (e.plan.go ? <p className="text-xs text-slate-600">Plan: {e.plan.t}</p>
        : <p className="flex items-start gap-2 rounded-xl bg-sky-500/10 px-3 py-2 text-sm text-sky-900"><Glyph k="checklist" className="mt-0.5 h-4 w-4 shrink-0" /><span><b className="block text-[11px] font-semibold uppercase tracking-wide">Plan</b>{e.plan.t}</span></p>)}
      {e.photos.length > 0 && <div>{e.photoLabel && <p className="mb-1 text-xs font-semibold text-slate-700">{e.photoLabel} · {e.photos.length}</p>}
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4" data-photo-group>{e.photos.slice(0, cap).map((p) => <Shot key={p.id} p={p}><PhotoView src={urls[p.storage_path]} full={full[p.storage_path]} path={p.storage_path} lazy alt={`${code} ${isResult(p.kind) ? photoCaption(p) : entryTitle(e)} ${clock(p.taken_at)}`} className="block aspect-square w-full" /></Shot>)}</div>
        {e.photos.length > cap && <button type="button" onClick={() => setAll(true)} className="mt-1 h-9 text-xs font-semibold text-sky-700">Show all {e.photos.length} photos</button>}</div>}
    </div></li>;
}

/** a result photo with its side under it (Growth side, Seed side, Sheet); any other photo as it is */
export function Shot({ p, children }: { p: { kind: string }; children: React.ReactNode }) {
  return isResult(p.kind) ? <figure className="min-w-0">{children}<figcaption className="text-center text-[11px] text-slate-600">{photoCaption({ kind: p.kind })}</figcaption></figure> : <>{children}</>;
}
