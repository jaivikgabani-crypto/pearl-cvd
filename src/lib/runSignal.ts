'use client';
// The signal-only Run Feed (0200, owner 29-12-2026): what the machine's log says (run_signal), made into the same entries as what
// people wrote. Four kinds only: milestones, collapsed changes and faults, one digest per shift, and everything a person entered.
// The rules that find the signals are in SQL (telemetry_signals); here they are worded and folded (tests/runSignal.test.ts).
import { useEffect, useMemo, useState } from 'react';
import { isOpen, SEALED_GASES, useLockState, useRecipesHidden } from './recipeLock';
import type { Series } from './plcSeries';
import { type FeedEntry, isAlert, minorTrim, shiftOf, shiftSummary, span } from './runFeed';
import { fmtN } from './runInsight';
import { supabase } from './supabase';

export type PlcHours = { treatment_h: number; growth_h: number; total_h: number };
export type Stage = 'treatment' | 'growth' | 'cooldown' | 'stopped';
export const STAGE_WORD: Record<Stage, string> = { treatment: 'Treatment', growth: 'Growth', cooldown: 'Cooldown', stopped: 'Stopped' };
export type SignalEvent = { kind: 'plasma' | 'growth' | 'treatment' | 'chamber' | 'step' | 'fault'; key: string; at: string; end: string; from: number | null; to: number | null; peak: number | null; /** the gas itself at a drift's worst: only for who may see it */ raw: number | null };
export type SignalAlarm = { at: string; end: string | null; labels: string[] };
export type SignalShift = { from: string; hours: number; temp_lo: number | null; temp_hi: number | null; fp: number | null; pres: number | null };
export type RunSignal = { connected: boolean; hours: PlcHours | null; stage: Stage | null; events: SignalEvent[]; alarms: SignalAlarm[]; shifts: SignalShift[]; /** which recipe LabVIEW named, as stretches of the run (0201) */ recipes?: { name: string; from: string; to: string }[] };

const GAS: Record<string, string> = { h2: 'H2', ch4: 'CH4', n2: 'N2', co2: 'CO2', ar: 'Ar' };
const FLOW: Record<string, string> = { chamber_flow: 'Chamber water flow', stage_flow: 'Stage water flow', mw_flow: 'MW water flow' };
const STEP: Record<string, { label: string; unit: string }> = { temp: { label: 'Temp', unit: '°C' }, fp: { label: 'Power', unit: 'W' }, pres: { label: 'Pressure', unit: 'Torr' } };
export const lasted = (from: string, to: string) => { const m = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 60_000)); return m < 90 ? `${m} min` : `${(m / 60).toFixed(1)} h`; };
const signed = (v: number) => `${v > 0 ? '+' : ''}${fmtN(v)}`;

/** one card's words for a signal from the log */
export function eventText(e: SignalEvent): { tag: string; line: string | null; alert: boolean; badge?: { t: string; tone: 'green' | 'red' | 'amber' } } {
  if (e.kind === 'plasma') return e.key === 'on' ? { tag: 'Plasma ignited', line: null, alert: false }
    : e.key === 'off_trip' ? { tag: 'Shutdown', line: 'Power was lost at once: no ramp-down', alert: true, badge: { t: 'Sudden / DB trip', tone: 'red' } }
      : { tag: 'Shutdown', line: e.peak && e.peak >= 5 ? `Ramp-down took ${lasted(new Date(Date.parse(e.at) - e.peak * 60_000).toISOString(), e.at)}` : null, alert: false, badge: { t: 'Normal ramp-down', tone: 'green' } };
  if (e.kind === 'treatment') return { tag: e.key === 'on' ? 'Treatment Run started' : 'Treatment Run ended', line: null, alert: false };
  if (e.kind === 'chamber') return { tag: e.key === 'open' ? 'Chamber opened' : 'Chamber closed · vacuum', line: e.from !== null && e.to !== null ? `${fmtN(e.from)} → ${fmtN(e.to)} Torr` : null, alert: false };
  if (e.kind === 'growth') return e.key === 'on' ? { tag: 'CH4 on · Growth started', line: null, alert: false } : { tag: 'CH4 off · Cooldown', line: null, alert: false };
  if (e.kind === 'step') { const s = STEP[e.key]; return { tag: `${s?.label ?? e.key} changed`, line: `${fmtN(e.from!)} → ${fmtN(e.to!)} ${s?.unit ?? ''}`.trim(), alert: false }; }
  const d = lasted(e.at, e.end);
  if (e.key === 'rp') return { tag: 'Reflected power spike', line: `Peak ${fmtN(e.peak!)} W${e.from !== null ? ` (usual ${fmtN(e.from)} W)` : ''} · ${d}`, alert: true };
  if (e.key === 'cda') return { tag: 'CDA air low', line: `Down to ${fmtN(e.peak!)} bar · ${d}`, alert: true };
  if (FLOW[e.key]) return { tag: `${FLOW[e.key]} dropped`, line: `${e.from ? `${Math.round((e.peak! / e.from - 1) * 100)}% · ` : ''}${d}`, alert: true };
  const gas = GAS[e.key.replace('drift_', '')] ?? e.key;
  return { tag: `${gas} MFC drift`, line: `${signed(e.peak!)}% from its set point · ${d}${e.raw !== null ? ` · ${fmtN(e.raw)} sccm` : ''}`, alert: true };
}

const MIN = 60_000;
/** how long before a person's "start" the log's chamber closing and plasma still belong to it */
const BEFORE_START = 12 * 60 * MIN;
const SHORT: Record<string, string> = { temp: 'Temp', fp: 'Power', pres: 'Pressure' };
/** "Temp -83 °C" */
const moved = (s: SignalEvent) => `${SHORT[s.key] ?? s.key} ${signed(Math.round((s.to! - s.from!) * 10) / 10)} ${STEP[s.key]?.unit ?? ''}`.trim();
/** the log's ramp-down start of a plasma-off event (its peak = minutes the ramp took) */
export const rampStart = (s: SignalEvent) => new Date(Date.parse(s.at) - (s.key === 'off_ramp' ? (s.peak ?? 0) : 0) * MIN).toISOString();

/** the recipe the machine named at that moment, else within 5 minutes of it (the newest one) */
export function recipeAt(named: NonNullable<RunSignal['recipes']>, iso: string): string[] {
  const at = Date.parse(iso); const near = named.filter((r) => Date.parse(r.from) - 5 * MIN <= at && at <= Date.parse(r.to) + 5 * MIN);
  const hit = near.find((r) => Date.parse(r.from) <= at && at <= Date.parse(r.to)) ?? near.at(-1);
  return hit ? [hit.name] : [];
}

/** steps that moved within 2 minutes of the first one are one change */
export function stepGroups(events: SignalEvent[]): SignalEvent[][] {
  const out: SignalEvent[][] = [];
  for (const s of events.filter((x) => x.kind === 'step' && x.from !== null && x.to !== null).sort((a, b) => a.at.localeCompare(b.at))) {
    const g = out.at(-1);
    if (g && Date.parse(s.at) - Date.parse(g[0].at) <= 2 * MIN && !g.some((x) => x.key === s.key)) g.push(s); else out.push([s]);
  }
  return out;
}

/** the person's entry that tells the same moment as this signal: the log's time goes onto it instead of a second card */
function partner<P>(cards: FeedEntry<P>[], s: SignalEvent): number {
  const at = Date.parse(s.at);
  const near = (types: FeedEntry['type'][], from: number, to: number) => cards.findIndex((c) => types.includes(c.type) && Date.parse(c.at) >= from && Date.parse(c.at) <= to);
  if (s.kind === 'plasma' && s.key !== 'on') return near(['shutdown'], Date.parse(rampStart(s)) - 30 * MIN, at + 30 * MIN);
  if (s.kind === 'growth') return near(s.key === 'on' ? ['start', 'resume'] : ['stop'], at - 30 * MIN, at + 30 * MIN);
  if ((s.kind === 'plasma' && s.key === 'on') || (s.kind === 'chamber' && s.key === 'closed')) return near(['start'], at - 30 * MIN, at + BEFORE_START);
  if (s.kind === 'chamber') return cards.findIndex((c) => c.type === 'stage' && /chamber open/i.test(`${c.tag ?? ''} ${c.photoLabel ?? ''}`) && Math.abs(Date.parse(c.at) - at) <= 120 * MIN);
  return -1;
}
const PLC_WORD: Record<string, string> = { 'plasma:on': 'Plasma ignited', 'plasma:off_ramp': 'Plasma off', 'plasma:off_trip': 'Plasma lost at once', 'growth:on': 'Growth started', 'growth:off': 'Cooldown started',
  'chamber:closed': 'Chamber closed · vacuum', 'chamber:open': 'Chamber opened' };

/** a run of routine SOP signatures in one shift is one card */
function oneStageCard<P>(list: FeedEntry<P>[]): FeedEntry<P>[] {
  const out: FeedEntry<P>[] = [];
  const plain = (e: FeedEntry<P>) => e.type === 'stage' && !e.badges?.some((b) => b.tone !== 'green') && !e.lines.some((l) => l.tone === 'red' || l.tone === 'amber');
  for (const e of list) { const p = out.at(-1);
    if (p && plain(e) && plain(p) && shiftOf(p.at).key === shiftOf(e.at).key) out[out.length - 1] = { ...p, at: e.at, by: p.by === e.by ? p.by : null, tag: 'Chamber prep', photoLabel: undefined, badges: p.badges ?? e.badges, lines: [...p.lines, ...e.lines], photos: [...p.photos, ...e.photos] };
    else out.push(e); }
  return out;
}

const median = (xs: (number | null | undefined)[]) => { const v = xs.filter((x): x is number => typeof x === 'number').sort((a, b) => a - b); return v.length ? v[Math.floor((v.length - 1) / 2)] : null; };

export type FeedInput<P> = {
  /** what people entered, oldest first */ human: FeedEntry<P>[];
  signal: RunSignal | null | undefined; now: number; running: boolean;
  /** end of a finished or shut-down run */ endAt: string | null;
  /** methane hours inside [from, to], for a machine without a log */ hoursIn: (from: number, to: number) => number;
};

/** the whole feed, oldest first */
export function buildFeed<P>({ human, signal, now, running, endAt, hoursIn }: FeedInput<P>): FeedEntry<P>[] {
  const cards: FeedEntry<P>[] = []; const folded: FeedEntry<P>[] = [];
  for (const e of oneStageCard(human)) (e.type === 'reading' && !isAlert(e) && (e.quiet || minorTrim(e)) ? folded : cards).push(e);
  const base = { by: null, changes: [], photos: [], quiet: false };
  const events = signal?.events ?? [];
  for (const s of events) {
    if (s.kind === 'step') continue;
    const w = eventText(s); const i = partner(cards, s); const ramp = s.kind === 'plasma' && s.key !== 'on' ? rampStart(s) : null;
    const plc = [...(ramp && ramp !== s.at && Date.parse(s.at) - Date.parse(ramp) >= 5 * MIN ? [{ t: 'Ramp-down started', at: ramp }] : []), { t: PLC_WORD[`${s.kind}:${s.key}`] ?? w.tag, at: s.at }];
    if (i >= 0) { const c = cards[i];
      cards[i] = { ...c, alert: c.alert || w.alert, badges: w.badge ? [...(c.badges ?? []), w.badge] : c.badges, plc: [...(c.plc ?? []), ...plc].sort((x, y) => x.at.localeCompare(y.at)),
        span: ramp ? { from: ramp, to: s.at } : c.span };
      continue; }
    cards.push({ ...base, id: `sg-${s.kind}-${s.key}-${s.at}`, at: s.at, type: s.kind === 'fault' ? 'episode' : 'milestone', tag: w.tag, alert: w.alert,
      badges: w.badge ? [w.badge] : undefined, lines: w.line ? [{ t: w.line }] : [], plc: ramp ? plc : undefined, span: { from: ramp ?? s.at, to: s.end } });
  }
  // temperature, power and pressure that moved together: one card, or part of the shut-down / recipe card of the same moment
  for (const g of stepGroups(events)) {
    const at = Date.parse(g[0].at); const moves = g.map((s) => ({ k: s.key, from: s.from!, to: s.to! })); const lines = g.map((s) => ({ t: `${SHORT[s.key] ?? s.key} ${eventText(s).line}` }));
    const i = cards.findIndex((c) => (c.type === 'recipe' && Math.abs(Date.parse(c.at) - at) <= 10 * MIN)
      || ((c.type === 'shutdown' || c.tag === 'Shutdown') && !!c.span && at >= Date.parse(c.span.from) - 2 * MIN && at <= Date.parse(c.span.to) + 2 * MIN));
    if (i >= 0) { cards[i] = { ...cards[i], lines: [...cards[i].lines, ...lines], moves: [...(cards[i].moves ?? []), ...moves] }; continue; }
    const to = g.map((s) => s.end).sort().at(-1)!;
    cards.push({ ...base, id: `sg-step-${g.map((s) => s.key).join('-')}-${g[0].at}`, at: g[0].at, type: 'episode', alert: false, span: { from: g[0].at, to }, moves,
      tag: g.length > 1 ? g.map(moved).join(' · ') : eventText(g[0]).tag, lines: g.length > 1 ? lines : [{ t: eventText(g[0]).line! }] });
  }
  for (const a of signal?.alarms ?? []) cards.push({ ...base, id: `al-${a.at}`, span: { from: a.at, to: a.end ?? a.at }, at: a.at, type: 'episode', tag: 'LabVIEW alarm', alert: true,
    lines: [{ t: a.labels.join(' · '), tone: 'red' }, { t: a.end ? `Lasted ${lasted(a.at, a.end)}` : 'Not cleared' }] });

  // one line per 12 h shift (ends 08:00 and 20:00 IST); the shift still open shows only the readings folded so far
  const cur = shiftOf(now).key; const plc = new Map((signal?.shifts ?? []).map((s) => [shiftOf(s.from).key, s]));
  const shifts = new Map<string, number>();
  for (const s of signal?.shifts ?? []) shifts.set(shiftOf(s.from).key, shiftOf(s.from).from);
  for (const e of folded) shifts.set(shiftOf(e.at).key, shiftOf(e.at).from);
  for (const [key, from] of shifts) {
    const mine = folded.filter((e) => shiftOf(e.at).key === key); const open = running && key === cur;
    if (open && !mine.length) continue;
    const to = Math.min(from + 12 * 3_600_000, open ? now : endAt ? Date.parse(endAt) : now);
    const sum = shiftSummary(mine); const p = plc.get(key);
    const hours = p ? p.hours : hoursIn(from, to);
    const temp = p && p.temp_lo !== null ? span([p.temp_lo, p.temp_hi]) : sum.temp;
    const fp = p ? p.fp : median(mine.map((e) => e.vals?.power)); const pres = p ? p.pres : median(mine.map((e) => e.params?.find((x) => x.k === 'chamber')?.v));
    const alerts = cards.filter((c) => isAlert(c) && shiftOf(c.at).key === key).length;
    const at = open ? mine.at(-1)!.at : new Date(Math.max(mine.length ? Date.parse(mine.at(-1)!.at) : from, Math.min(to, from + 12 * 3_600_000 - 1))).toISOString();
    const notes = human.filter((e) => shiftOf(e.at).key === key && (e.type === 'defect' || !!e.plan || !!e.defects?.length || !!e.events?.length || e.lines.some((l) => l.tone === 'quote')));
    cards.push({ ...base, id: `dg-${key}`, at, type: 'digest', notes, span: { from: new Date(from).toISOString(), to: new Date(Math.max(from, to)).toISOString() }, quiet: true, tag: open ? 'This shift so far' : 'Shift digest', folded: mine,
      photos: mine.flatMap((e) => e.photos),
      lines: [{ t: [`${fmtN(Math.round(hours * 10) / 10)} h`, temp ? `${temp} °C` : null, fp !== null && fp !== undefined ? `${fmtN(fp)} W` : null, pres !== null && pres !== undefined ? `${fmtN(pres)} Torr` : null,
        alerts ? `${alerts} alert${alerts > 1 ? 's' : ''}` : 'no alerts'].filter(Boolean).join(' · ') }] });
  }
  const named = signal?.recipes ?? [];
  for (const [i, c] of cards.entries()) {
    const names = c.type === 'digest' && c.span ? [...new Set(named.filter((r) => Date.parse(r.from) <= Date.parse(c.span!.to) && Date.parse(r.to) >= Date.parse(c.span!.from)).map((r) => r.name))] : recipeAt(named, c.at);
    if (names.length) cards[i] = { ...c, recipes: names };
  }
  return cards.sort((a, b) => a.at.localeCompare(b.at));
}

/** the pinned line above the feed */
export function health(feed: FeedEntry[], signal: RunSignal | null | undefined): { ok: boolean; text: string } {
  const alerts = feed.filter(isAlert).length; const trips = (signal?.events ?? []).filter((e) => e.key === 'off_trip').length;
  const t = signal?.connected ? `${trips} trip${trips === 1 ? '' : 's'}` : null;
  return alerts ? { ok: false, text: [`${alerts} alert${alerts > 1 ? 's' : ''}`, t].filter(Boolean).join(' · ') } : { ok: true, text: ['Clean run', t].filter(Boolean).join(' · ') };
}

/** An answer kept in memory only, never on the phone's storage (an unlocked Owner's holds gas values). Another key never shows the old
 *  answer: phones are shared. `every` asks again while the screen is on; offline the last answer stays. */
export function useLive<T>(key: string | null, ask: () => PromiseLike<{ data: unknown; error: unknown }>, every = 0): T | null {
  const [got, setGot] = useState<{ key: string; data: T } | null>(null);
  useEffect(() => {
    if (!key) return; let stop = false;
    const read = () => void Promise.resolve(ask()).then(({ data, error }) => { if (!stop && !error && data) setGot({ key, data: data as T }); }).catch(() => undefined);
    read();
    const t = every ? setInterval(() => { if (document.visibilityState === 'visible') read(); }, every) : null;
    return () => { stop = true; if (t) clearInterval(t); };
  }, [key, every]); // eslint-disable-line react-hooks/exhaustive-deps -- ask is read once per key
  return got && got.key === key ? got.data : null;
}

/** what a locked Owner gets of a run's signals and chart series: no recipe name, no CH4 / N2 / CO2 / Ar drift */
const sealed = (key: string) => (SEALED_GASES as readonly string[]).some((g) => key === `drift_${g}` || key === `${g}_drift`);
export const lockedSignal = (s: RunSignal): RunSignal => ({ ...s, recipes: [], events: s.events.filter((e) => !sealed(e.key)) });
export function lockedSeries(s: Series): Series {
  const cut = (rows: Series['points']) => rows?.map((r) => ({ ...r, recipe: null, stats: Object.fromEntries(Object.entries(r.stats ?? {}).filter(([k]) => !sealed(k))) }));
  return { ...s, hours: cut(s.hours), points: cut(s.points) };
}
/** the chart series as this phone may show it now */
export function useShownSeries(s: Series | null): Series | null {
  const hidden = useRecipesHidden();
  return useMemo(() => (s && hidden ? lockedSeries(s) : s), [s, hidden]);
}

/** the signals of one run, asked again every minute while it runs. `who` as for useTelemetry: what comes depends on the person. */
export function useRunSignal(cycleId: string | null | undefined, who: string | null | undefined, running: boolean): RunSignal | null {
  useLockState(who);
  const hidden = useRecipesHidden();
  const data = useLive<RunSignal>(cycleId && who ? `${who}:${cycleId}${isOpen(who) ? ':open' : ''}` : null, () => supabase().rpc('run_signal', { p_cycle: cycleId }), running ? 60_000 : 0);
  return useMemo(() => (data && Array.isArray(data.events) ? (hidden ? lockedSignal(data) : data) : null), [data, hidden]);
}
