'use client';
// What the machine's log says (run_signal), made into the same entries as what people wrote (0200; 0208, owner 31-12-2026):
// every entry a person made, the run's milestones, and the high-signal events only. A plasma trip or a pressure loss shows at once;
// a fault, an alarm or a temperature / power / pressure excursion only when it did not clear within 5 minutes. No digests.
// The rules that find the signals are in SQL (telemetry_signals); here they are worded and picked (tests/runSignal.test.ts).
import { useEffect, useMemo, useState } from 'react';
import { isOpen, SEALED_GASES, useLockState, useRecipesHidden } from './recipeLock';
import type { Series } from './plcSeries';
import { type FeedEntry, feedCounts, shiftOf } from './runFeed';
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
  // a card with photos stands alone: photos of two moments are never in one strip
  const plain = (e: FeedEntry<P>) => e.type === 'stage' && !e.photos.length && !e.badges?.some((b) => b.tone !== 'green') && !e.lines.some((l) => l.tone === 'red' || l.tone === 'amber');
  for (const e of list) { const p = out.at(-1);
    if (p && plain(e) && plain(p) && shiftOf(p.at).key === shiftOf(e.at).key) out[out.length - 1] = { ...p, at: e.at, by: p.by === e.by ? p.by : null, tag: 'Chamber prep', photoLabel: undefined, badges: p.badges ?? e.badges, lines: [...p.lines, ...e.lines] };
    else out.push(e); }
  return out;
}

/** shorter than this and gone again: a blip, kept in the raw log only */
export const PERSIST_MIN = 5;
/** a move that goes back within this is one excursion, not two changes */
const RETURN_MS = 2 * 60 * MIN;
const BACK_WITHIN: Record<string, number> = { temp: 15, fp: 200, pres: 3 };
/** alarms that cannot wait the 5 minutes: the vacuum is gone or the power tripped */
const AT_ONCE = /vacuum|trip/i;
const minutes = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / MIN;

export type Excursion = { key: string; at: string; end: string; from: number; peak: number };
/** the log's steps as excursions (went and came back) and plain changes */
export function sortSteps(events: SignalEvent[]): { excursions: Excursion[]; changes: SignalEvent[] } {
  const steps = events.filter((x) => x.kind === 'step' && x.from !== null && x.to !== null).sort((a, b) => a.at.localeCompare(b.at));
  const excursions: Excursion[] = []; const changes: SignalEvent[] = []; const used = new Set<SignalEvent>();
  for (const s of steps) {
    if (used.has(s)) continue;
    // 0208: the database saw it come back by itself; its peak is where it went
    if (s.peak !== null) { excursions.push({ key: s.key, at: s.at, end: s.end, from: s.from!, peak: s.peak }); continue; }
    const next = steps.find((x) => x.key === s.key && !used.has(x) && x !== s && x.at > s.at);
    if (next && next.peak === null && Date.parse(next.at) - Date.parse(s.at) <= RETURN_MS && Math.abs(next.to! - s.from!) < (BACK_WITHIN[s.key] ?? 0)) {
      used.add(next); excursions.push({ key: s.key, at: s.at, end: next.at, from: s.from!, peak: s.to! }); continue; }
    changes.push(s);
  }
  return { excursions, changes };
}

export type FeedInput<P> = {
  /** what people entered, oldest first */ human: FeedEntry<P>[];
  signal: RunSignal | null | undefined; now: number; running: boolean;
  /** end of a finished or shut-down run */ endAt: string | null;
};

const state = (ongoing: boolean, running: boolean) => (ongoing ? { t: 'Ongoing', tone: 'red' as const } : running ? { t: 'Recovered', tone: 'green' as const } : { t: 'Cleared', tone: 'green' as const });

/** the whole feed, oldest first */
export function buildFeed<P>({ human, signal, now, running, endAt }: FeedInput<P>): FeedEntry<P>[] {
  const cards: FeedEntry<P>[] = oneStageCard(human);
  const base = { by: null, changes: [], photos: [], quiet: false };
  const events = signal?.events ?? [];
  const treated = events.some((s) => s.kind === 'treatment');
  for (const s of events) {
    if (s.kind === 'step') continue;
    const fault = s.kind === 'fault';
    if (fault && minutes(s.at, s.end) < PERSIST_MIN) continue;
    const w = eventText(s); const i = partner(cards, s); const ramp = s.kind === 'plasma' && s.key !== 'on' ? rampStart(s) : null;
    const plc = [...(ramp && ramp !== s.at && Date.parse(s.at) - Date.parse(ramp) >= 5 * MIN ? [{ t: 'Ramp-down started', at: ramp }] : []), { t: PLC_WORD[`${s.kind}:${s.key}`] ?? w.tag, at: s.at }];
    if (i >= 0) { const c = cards[i];
      cards[i] = { ...c, alert: c.alert || w.alert, badges: w.badge ? [...(c.badges ?? []), w.badge] : c.badges, plc: [...(c.plc ?? []), ...plc].sort((x, y) => x.at.localeCompare(y.at)),
        span: ramp ? { from: ramp, to: s.at } : c.span };
      continue; }
    const unloaded = s.kind === 'chamber' && s.key === 'open' && !!endAt && Date.parse(s.at) >= Date.parse(endAt);
    const tag = unloaded ? 'Unloaded · chamber opened' : s.kind === 'growth' && s.key === 'on' && treated ? 'Treatment → Growth' : w.tag;
    cards.push({ ...base, id: `sg-${s.kind}-${s.key}-${s.at}`, at: s.at, type: fault ? 'episode' : 'milestone', tag, alert: w.alert,
      badges: fault ? [state(running && now - Date.parse(s.end) < 10 * MIN, running)] : w.badge ? [w.badge] : undefined,
      lines: w.line ? [{ t: w.line }] : [], plc: ramp ? plc : undefined, span: { from: ramp ?? s.at, to: s.end } });
  }
  const { excursions, changes } = sortSteps(events);
  for (const x of excursions) {
    if (minutes(x.at, x.end) < PERSIST_MIN) continue;
    const s = STEP[x.key]; const lost = x.key === 'pres' && x.peak <= x.from * 0.8;
    cards.push({ ...base, id: `ex-${x.key}-${x.at}`, at: x.at, type: 'episode', alert: true, span: { from: x.at, to: x.end }, badges: [state(false, running)],
      tag: lost ? 'Pressure loss' : `${s?.label ?? x.key} excursion`, lines: [{ t: `Peak ${fmtN(x.peak)} ${s?.unit ?? ''} (from ${fmtN(x.from)}) · ${lasted(x.at, x.end)}` }] });
  }
  // temperature, power and pressure that moved together: one card, or part of the shut-down / recipe card of the same moment
  for (const g of stepGroups(changes)) {
    const at = Date.parse(g[0].at); const moves = g.map((s) => ({ k: s.key, from: s.from!, to: s.to! })); const lines = g.map((s) => ({ t: `${SHORT[s.key] ?? s.key} ${eventText(s).line}` }));
    const i = cards.findIndex((c) => (c.type === 'recipe' && Math.abs(Date.parse(c.at) - at) <= 10 * MIN)
      || ((c.type === 'shutdown' || c.tag === 'Shutdown') && !!c.span && at >= Date.parse(c.span.from) - 2 * MIN && at <= Date.parse(c.span.to) + 2 * MIN));
    if (i >= 0) { cards[i] = { ...cards[i], lines: [...cards[i].lines, ...lines], moves: [...(cards[i].moves ?? []), ...moves] }; continue; }
    const to = g.map((s) => s.end).sort().at(-1)!;
    // a fifth of the pressure gone and not back is a loss, not a setting
    const lost = g.some((s) => s.key === 'pres' && s.to! <= s.from! * 0.8);
    cards.push({ ...base, id: `sg-step-${g.map((s) => s.key).join('-')}-${g[0].at}`, at: g[0].at, type: 'episode', alert: lost, span: { from: g[0].at, to }, moves,
      tag: lost ? 'Pressure loss' : g.length > 1 ? g.map(moved).join(' · ') : eventText(g[0]).tag, lines: g.length > 1 || lost ? lines : [{ t: eventText(g[0]).line! }] });
  }
  for (const a of signal?.alarms ?? []) {
    const lastedMin = minutes(a.at, a.end ?? (running ? new Date(now).toISOString() : a.at));
    if (lastedMin < PERSIST_MIN && !(!a.end && !running) && !a.labels.some((l) => AT_ONCE.test(l))) continue;
    cards.push({ ...base, id: `al-${a.at}`, span: { from: a.at, to: a.end ?? a.at }, at: a.at, type: 'episode', tag: 'LabVIEW alarm', alert: true,
      badges: [a.end ? state(false, running) : running ? state(true, running) : { t: 'Not cleared', tone: 'amber' }],
      lines: [{ t: a.labels.join(' · '), tone: 'red' }, ...(a.end || running ? [{ t: `${a.end ? 'Lasted' : 'On for'} ${lasted(a.at, a.end ?? new Date(now).toISOString())}` }] : [])] });
  }
  const named = signal?.recipes ?? [];
  for (const [i, c] of cards.entries()) { const names = recipeAt(named, c.at); if (names.length) cards[i] = { ...c, recipes: names }; }
  return cards.sort((a, b) => a.at.localeCompare(b.at));
}

/** the alerts badge of the vital strip */
export function health(feed: FeedEntry[]): { ok: boolean; text: string } {
  const { alerts, defects } = feedCounts(feed);
  const t = [alerts ? `${alerts} alert${alerts > 1 ? 's' : ''}` : null, defects ? `${defects} defect${defects > 1 ? 's' : ''}` : null].filter(Boolean).join(' · ');
  return { ok: !t, text: t || 'Clean run' };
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
