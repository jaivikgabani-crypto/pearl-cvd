'use client';
/* eslint-disable @typescript-eslint/no-explicit-any -- rows straight from the database */
// Owner / admin machine page. Owner 15-12-2026: "the owner cannot easily understand what run is running, the details of the current run,
// the facts, the observations of the operator or supervisor, the photos, the parameters and their changes … well organised, not
// cluttered". So: one run card on top (what is running, how far, is it healthy, the floor's plan), then four tabs that each answer
// one question: This run (the facts and the latest from the floor) · Parameters (now, and every change) · Floor notes (what the
// operators and supervisors wrote, by day, with their photos) · Photos (by day and by moment, with the time and who took them).
// The data is loaded by useRunData; OwnerRun only draws, so it can be previewed. Read only, through the same rules as Running data.
import { PeCode } from '@/components/PeCode';
import { ResultState } from '@/components/EditResult';
import ResultBy from '@/components/ResultBy';
import { describeSaved, FAILED, noteText, rateU, type SavedTest } from '@/lib/leakRules';
import { type EditCell, heightGrid } from '@/lib/resultEdit';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import ActIcon from '@/components/ActIcon';
import PhotoView from '@/components/PhotoView';
import type { PhotoInfo } from '@/lib/photoInfo';
import { isResult, photoCaption, resultOrder } from '@/lib/thumbs';
import { BatchName, Button, Card, List, Loading, Row, Section } from '@/components/ui';
import { batchName, batchTag } from '@/lib/batchName';
import { batchCode } from '@/lib/peCode';
import { gainCt } from '@/lib/command';
import { depositionHours, hhmm, type Floor, type Machine, machineStatusLabel, batchHint, stoppedSince } from '@/lib/floor';
import { memItem } from '@/lib/answer';
import { memGet } from '@/lib/db';
import { supabase } from '@/lib/supabase';
import { type Photo, type RunData, useRunData } from '@/lib/runData';
import { useSession } from '@/lib/session';
import { staffOf } from '@/lib/staff';
import { Spark } from './RunningData';
import ParamChart from './ParamChart';
import PrepCard from './PrepCard';
import HolderMap, { type HolderUi } from './HolderMap';
import { fmtN, ISSUES, logging, machineEvents, num, PARAMS, reportAsReading, paramRows, pieceHealth, projection, goodRate, type Reading, remarkEvents, rpPct, usualGrowth, verdict } from '@/lib/runInsight';
import Overview, { StartTime, StopResume, type View } from './Overview';
import PauseEdit from './PauseEdit';
import ShutdownEdit from './ShutdownEdit';
import { isOwner } from '@/lib/desk';
import { isOpen, useRecipesHidden, withoutGases } from '@/lib/recipeLock';
import { buildFeed, health, type PlcHours, STAGE_WORD, type Stage, useLive, useRunSignal, useShownSeries } from '@/lib/runSignal';
import { plcOf, useTelemetry } from '@/lib/telemetry';
import { PLC_PARAMS, plcParams, pointsOf, type Series } from '@/lib/plcSeries';
import PlcMark from './PlcMark';
import HandoverCard from './HandoverCard';
import { plansText, tagChips } from '@/lib/shiftHandover';
import { useObsChips } from '@/lib/useObsChips';
import RunFeed, { type Entry, entryTitle, Shot, shotInfo } from './RunFeed';
import RunTimeline from './RunTimeline';
import VitalStrip from './VitalStrip';
import { estimateHeight, lastRate } from '@/lib/runEstimate';
import { useDefectTypes } from '@/lib/useDefectTypes';
import { peText, usePeNames } from '@/lib/peNames';
import { bandOf, feedCounts, isOkay, mayRunFeed, mergeDefects, observed, readingMetrics, splitRemark } from '@/lib/runFeed';

const TZ = 'Asia/Kolkata';
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: TZ, day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
const clock = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
const day = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: TZ, day: '2-digit', month: 'short' }) : '—');
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: TZ });
const dayName = (iso: string, now: number) => { const k = dayKey(iso);
  return k === dayKey(new Date(now).toISOString()) ? 'Today' : k === dayKey(new Date(now - 864e5).toISOString()) ? 'Yesterday' : new Date(iso).toLocaleDateString('en-IN', { timeZone: TZ, weekday: 'short', day: '2-digit', month: 'short' }); };
const ago = (iso: string | null | undefined, now: number) => { if (!iso) return '—'; const h = (now - new Date(iso).getTime()) / 3_600_000;
  return h < 1 ? `${Math.max(1, Math.round(h * 60))} min ago` : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`; };
const LEVEL = { good: { t: 'Growing normally', c: 'bg-emerald-500/10 text-emerald-800', d: 'bg-emerald-500' },
  watch: { t: 'Needs a look', c: 'bg-amber-400/15 text-amber-900', d: 'bg-amber-500' },
  problem: { t: 'Problem', c: 'bg-red-500/10 text-red-800', d: 'bg-red-500' } } as const;
// the values on the operator's form, in that order; chamber and plenum have a set and an actual
const FLOOR_PARAMS = [
  { key: 'temp', label: 'Temp', unit: '°C' }, { key: 'power', label: 'Power', unit: 'W' }, { key: 'ref_power', label: 'Reflected power', unit: 'W' },
  { key: 'chamber', set: 'chamber_set', label: 'Chamber', unit: '' }, { key: 'plenum', set: 'plenum_set', label: 'Plenum', unit: '' }, { key: 'h2', label: 'H2', unit: 'sccm' },
  { key: 'moly_temp', label: 'Moly temp', unit: '°C' }, { key: 'm_torr', label: 'Pressure', unit: 'mTorr' }, { key: 'ch4', label: 'CH4', unit: 'sccm' },
  { key: 'n2', label: 'N2', unit: 'sccm' }, { key: 'o2', label: 'O2', unit: 'sccm' }, { key: 'ar', label: 'Ar', unit: 'sccm' },
] as const;
const CHANGE_KEYS = FLOOR_PARAMS.flatMap((p) => ('set' in p ? [p.set, p.key] : [p.key]));
// what a person changes on the machine (power, the set points, the gases); temperature, reflected power and the actual pressures follow
// by themselves, so they are shown on the Parameters list but are not "changes made" (owner 15-12-2026: parameters and the changes)
const SETTING_KEYS = ['power', 'chamber_set', 'plenum_set', 'h2', 'ch4', 'n2', 'o2', 'ar'];
const keyLabel = (k: string) => { const p = FLOOR_PARAMS.find((x) => x.key === k || ('set' in x && x.set === k));
  return !p ? k : 'set' in p ? `${p.label} ${p.set === k ? 'set' : 'act.'}` : p.label; };
const keyUnit = (k: string) => FLOOR_PARAMS.find((x) => x.key === k)?.unit ?? '';
const hasValues = (r: Reading) => CHANGE_KEYS.some((k) => num(r[k]) !== null);

type Act = { label: string; sub?: string; view: View; ic?: string };
type Tab = 'story' | 'params' | 'photos';
// the SOP step names (0130) as the Run Feed shows them
/** the title of a stage in the Run Feed; chamber_load and condition_check are "Chamber prep", the escalation steps "Escalation" */
const STAGE_TITLE: Record<string, string> = { chamber_open: 'Chamber open', o2_treatment: 'O₂', backside_clean: 'Back-side cleaning', submit_vault: 'Vault handover', submit_laser: 'Laser handover',
  change_moly: 'Rework', change_pieces: 'Rework', interchange: 'Rework' };
const STAGE: Record<string, string> = { chamber_load: 'Chamber load', condition_check: 'Condition & particle check', change_moly: 'Rework · change moly', change_pieces: 'Rework · change piece(s)',
  interchange: 'Rework · interchange positions', o2_treatment: 'O₂ treatment', h2_run: 'Escalation · H₂ run', oring: 'Escalation · O-ring clean / replace', plasma_on: 'Escalation · O-Ring + Plasma on',
  plasma_off: 'Escalation · plasma off', maintenance_transfer: 'Escalation · sent to Maintenance', chamber_open: 'Chamber open — lot condition', backside_clean: 'Back-side carbon cleaning',
  submit_vault: 'Submitted to the vault', submit_laser: 'Submitted to laser' };
const secs = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const hrs = (h: number) => hhmm(h);   // H:MM everywhere (owner 21-12-2026)
/** Σ methane segments up to `stop` (0130); a run without segments counts start → stop */
const segHours = (segs: any[] | undefined, startAt: string | null, stopIso: string | null, now: number) => {
  const stop = stopIso ? Date.parse(stopIso) : now; const g = segs?.length ? segs : startAt ? [{ start_at: startAt, end_at: null }] : [];
  return g.reduce((h: number, x: any) => h + Math.max(0, Math.min(x.end_at ? Date.parse(x.end_at) : stop, stop) - Date.parse(x.start_at)), 0) / 3_600_000; };

/** the batch of the past run that is open: its photos go on top of the page. id null = still loading. null = the batch on the machine now */
export type PastBatch = { id: string | null; no: string | null } | null;
export default function OwnerMachine({ m, go, onFloor, initialPick = null, onPast, look = false }: { /** Run Feed screen: nothing to do or change here */ look?: boolean; m: Machine; go: (v: View) => void; onFloor: () => void; initialPick?: string | null; onPast?: (b: PastBatch) => void }) {
  const { can, person, boot } = useSession(); const [pick, setPick] = useState<string | null>(initialPick); const d = useRunData(m, pick, staffOf(boot));
  const hui = useState<HolderUi>({ pick: null, fixing: false });
  const past = !!pick && pick !== m.cycle?.id; const pastId: string | null = (past && d?.cyc.batch_id) || null, pastNo: string | null = (past && d?.batch?.batch_no) || null;
  useEffect(() => { onPast?.(past && !(pastId && pastId === m.batch?.id) ? { id: pastId, no: pastNo } : null); }, [past, pastId, pastNo, m.batch?.id, onPast]);
  useEffect(() => () => onPast?.(null), [onPast]);
  const owner = isOwner(person, boot);   // owner 15-12-2026: the owner watches; readings, defects, shut down and photos are floor work
  // the floor steps an admin may also do here; everything else is on the floor screen
  const shut = m.state === 'operational' && !!m.cycle?.shutdown_at;
  const actions: Act[] = [];
  if (look) { if (d === undefined) return <Loading text="Loading the Run Feed…" />; if (d === null) return <Card><p className="text-sm text-slate-700">No run on this machine yet.</p></Card>;
    return <OwnerRun m={m} d={d} actions={actions} go={go} onFloor={onFloor} pick={setPick} look />; }
  if (!owner && m.state === 'operational' && !shut && can('floor.reading')) actions.push({ label: 'Add reading', sub: 'Values pre-filled · photos inside', view: 'reading', ic: 'reading' });
  if (!owner && m.state === 'operational' && !shut && can('floor.reading')) actions.push({ label: 'Report a defect', sub: 'Dots, cloud, crack, over heat', view: 'defect', ic: 'defect' });
  if (!owner && m.state === 'operational' && !shut && can('floor.end_cycle')) actions.push({ label: 'Shut down', sub: 'Time, reason and photo', view: 'end', ic: 'end' });
  if (!owner && can('floor.photos')) actions.push({ label: 'Machine photos', sub: 'Take a photo of the machine', view: 'photos', ic: 'photos' });
  // owner 21-12-2026: no more "Loading PE01's run…" — the work, the quick links and the run header come from the floor snapshot at once; only the feed waits
  if (d === undefined && past) return <div role="status" aria-live="polite" className="surface p-3 text-sm text-slate-600">Loading this run…</div>;   // never the running batch's name over a past run
  if (d === undefined) return <RunShell m={m} holder={pick ? null : <HolderMap m={m} ui={hui} />} actions={pick ? [] : actions} go={go} onFloor={onFloor} />;
  if (d === null) return <div className="space-y-4"><QuickLinks m={m} batchNo={m.batch?.batch_no ?? null} /><Card><p className="font-semibold">{m.code} · {machineStatusLabel(m)}</p><p className="text-sm text-slate-600">No run on this machine yet.</p></Card>
    <Work m={m} actions={actions} go={go} onFloor={onFloor} /></div>;
  const current = !pick || d.cyc.id === m.cycle?.id || pick === d.runs[0]?.id;
  return <OwnerRun m={m} d={d} actions={current ? actions : []} go={go} onFloor={onFloor} holder={m.batch && current && d.cyc.id === m.cycle?.id ? <HolderMap m={m} ui={hui} /> : null} startTime={m.cycle && current ? <><StartTime m={m} /><ShutdownEdit m={m} /><PauseEdit m={m} /></> : null} pick={setPick} />;
}

/** the owner page itself, drawn from RunData (no loading here) */
export function OwnerRun({ m, d, actions, go, onFloor, holder, startTime, pick, look = false }: { look?: boolean; m: Machine; d: RunData; actions: Act[]; go: (v: View) => void; onFloor: () => void; /** the live holder (current run only) */ holder?: React.ReactNode; startTime?: React.ReactNode; pick?: (id: string) => void }) {
  const { person } = useSession();
  const { cyc: cyc0, runs, reasons, rd: rd0, reps, hist: hist0, who, ph, urls, full, batch, recipe: recipe0, cells, now, leaks = [], heat = [], feed = null, clean = null } = d;
  // 0193: a locked Owner gets no gas value and no recipe from this run, also not from the copy the phone already has
  const hidden = useRecipesHidden(); const recipe = hidden ? null : recipe0;
  // gases: only for an unlocked Owner, also from the copy a shared phone still holds of the last person's read
  const sealed = !isOpen(person?.personId ?? null);
  const rd = useMemo(() => (sealed ? withoutGases(rd0) : rd0), [rd0, sealed]); const hist = useMemo(() => (sealed ? withoutGases(hist0) : hist0), [hist0, sealed]);
  // PE10 (21-12-2026): an Admin edit of the start time reaches the live floor copy (m.cycle) first; the run loaded on open kept the old
  // start, so the header, the progress bar and the Run Feed disagreed with Deposition. The running cycle reads start / shut down /
  // segments from the live copy, and every hour on this page comes from one depositionHours() call.
  const live = cyc0?.status === 'running' && m.cycle?.id === cyc0.id ? m.cycle : null;
  const cyc = useMemo(() => (live ? { ...cyc0, start_at: live.start_at ?? cyc0.start_at, shutdown_at: live.shutdown_at ?? cyc0.shutdown_at } : cyc0), [cyc0, live]);
  // the batch on the machine now says something about this run only when it is this run's batch; a past run shows its own (owner 23-12-2026)
  const mb = cyc.batch_id && cyc.batch_id === m.batch?.id ? m.batch : null; const mc = m.cycle?.id === cyc.id ? m.cycle : null;
  const liveSegs = live?.segments?.length ? live.segments : null;
  const [chart, setChart] = useState<{ key: string; label: string; unit: string; set?: string; /** its series in the machine's log */ plc?: string } | null>(null);
  const [tab, setTab] = useState<Tab>('story'); const [timeline, setTimeline] = useState(false);
  const running = cyc.status === 'running'; const shutAt: string | null = cyc.shutdown_at ?? mc?.shutdown_at ?? null;
  const run = batchTag(mb, m.code)?.run ?? batchTag(batch, m.code)?.run ?? cyc.run_no ?? cyc.kodllin_job_no ?? null;
  // the machine's runs before this one: the last-10 baseline (owner 20-12-2026: µm/h vs the reactor's last 10 runs)
  const before = useMemo(() => runs.filter((c) => c.id !== cyc.id && c.status !== 'running' && (!cyc.start_at || !c.start_at || c.start_at < cyc.start_at)), [runs, cyc]); const done = useMemo(() => before.slice(0, 10), [before]);
  const usual = usualGrowth(before); const base = usual?.rate ?? null;
  const name = (id?: unknown) => (typeof id === 'string' && who[id]) || null;
  const byOf = (r: Reading) => name(r.created_by) ?? (r.kodllin_id ? 'Kodllin' : null);
  const phOf = (id: string) => ph.filter((p) => (p.entity_type === 'reading' || p.entity_type === 'defect_report') && p.entity_id === id);
  const runPh = ph.filter((p) => p.entity_type === 'cycle'); const machPh = ph.filter((p) => p.entity_type === 'machine');

  // 0200: what the machine's own log says about this run (nothing on an unconnected machine)
  const sig = useRunSignal(cyc.id, person?.personId, running);
  const tel = useTelemetry(person?.personId);
  const plc: PlcHours | null = (running && plcOf(tel.list, cyc.id)) || sig?.hours || null;
  const plcGrowth = plc?.growth_h || null;
  const series = useShownSeries(useLive<Series>(tab === 'params' && person && cyc.start_at ? `series:${person.personId}:${cyc.id}${isOpen(person.personId) ? ':open' : ''}` : null,
    () => supabase().rpc('telemetry_series', { p_machine: m.id, p_from: new Date(Date.parse(cyc.start_at) - 3_600_000).toISOString(),
      p_to: cyc.end_at ?? (shutAt ? new Date(Date.parse(shutAt) + 6 * 3_600_000).toISOString() : null) }), running ? 60_000 : 0));
  const logged = plcParams(series, sealed);
  const logOf = (key?: string) => (key && !(sealed && PLC_PARAMS.find((x) => x.key === key)?.gas) ? pointsOf(series, key) : []);

  const a = useMemo(() => {
    const endMs = running ? (shutAt ? new Date(shutAt).getTime() : now) : cyc.end_at ? new Date(cyc.end_at).getTime() : now;
    const hours = plcGrowth ?? (live ? depositionHours(live, now) : cyc.start_at ? (endMs - new Date(cyc.start_at).getTime()) / 3_600_000 : num(cyc.run_hours));
    const vals = rd.filter(hasValues);
    const rows = paramRows(vals, hist); const both = [...rd, ...reps].sort((x, y) => x.taken_at.localeCompare(y.taken_at));
    const health = pieceHealth(both); const log = logging(vals, cyc.start_at, endMs);
    const last = vals.at(-1) ?? null; const lastGapH = last ? (now - new Date(last.taken_at).getTime()) / 3_600_000 : null;
    const pr = projection({ hours, startIso: cyc.start_at, startHeight: cells?.startH ?? num(cyc.avg_batch_height),
      pastHours: done.map((c) => num(c.run_hours)).filter((x): x is number => x !== null && x > 0),
      pastRates: done.map(goodRate).filter((x): x is number => x !== null) });
    const events = machineEvents(both);
    const planned = [...both].reverse().find((x) => x.plan) ?? null;
    return { hours, rows, health, log, last, pr, events, planned, vals, v: verdict({ running: running && !shutAt, lastGapH, rows, health, rp: rpPct(last), events }) };
  }, [rd, reps, hist, cyc, cells, done, running, shutAt, now, live, plcGrowth]);

  // one timeline of everything that happened in the run, oldest first: start, readings (with what changed), defect reports, recipe changes, shut down
  const chips = useObsChips();   // the words of the ticks: read again when the list changes
  const defectList = useDefectTypes().version;   // and the Admin's defect types (0208)
  const entries = useMemo(() => {
    const out: Entry[] = [];
    // loaded on the machine for this cycle (not the first load of a lot that is on its second): the holder photo belongs to that moment
    const loadedAt = mb?.loaded_at ?? batch?.loaded_at ?? null;
    const loaded = !!loadedAt && !!cyc.start_at && loadedAt < cyc.start_at && Date.parse(cyc.start_at) - Date.parse(loadedAt) < 48 * 3_600_000;
    if (loaded) out.push({ id: 'load', at: loadedAt, type: 'load', tag: 'Loading', by: null, changes: [], photos: runPh.filter((p) => p.kind === 'plotting'), quiet: false, lines: [{ t: 'Loaded on the machine' }] });
    if (cyc.start_at) out.push({ id: 'start', at: cyc.start_at, type: 'start', by: cyc.started_by_name ?? null, changes: [], photos: loaded ? [] : runPh.filter((p) => p.kind === 'plotting'), quiet: false,
      lines: [{ t: `Methane start · cycle ${cyc.cycle_no}${recipe ? ` · recipe ${recipe}` : ''}` }, { t: `Started ${when(cyc.start_at)}${cyc.started_by_name ? ` by ${cyc.started_by_name}` : ''}` }] });
    let prev: Reading | null = null; const band = bandOf(hist); const stepOf = (k: string) => PARAMS.find((p) => p.key === k)?.step ?? 1;
    for (const r of [...rd, ...reps].sort((x, y) => x.taken_at.localeCompare(y.taken_at))) {
      const lines: Entry['lines'] = []; const isRep = !!r.report; let defects: Entry['defects'] = [], events: string[] = [];
      if (isRep) {
        const dc = (r.defect_cells ?? {}) as Record<string, number[]>; const df = (r.defects ?? {}) as Record<string, number>;
        defects = ISSUES.filter((i) => Number(df[i.key] ?? 0) > 0).map((i) => ({ label: i.label, n: Number(df[i.key]), pieces: dc[i.key], serious: i.serious }));
        events = remarkEvents(r.remark).map((e) => e.label);
        if (r.note) lines.push({ t: String(r.note), tone: 'quote' });
      } else {
        const x = splitRemark(r.remark), tk = tagChips(r.obs_tags), o = tk ? { defects: tk, events: [] } : observed(r.observation); defects = mergeDefects(x.defects, o.defects); events = [...new Set([...x.events, ...o.events])];
        if (r.observation && !isOkay(r.observation)) lines.push({ t: String(r.observation), tone: 'quote' });
        if (x.rest && !isOkay(x.rest)) lines.push({ t: x.rest });
      }
      const plan = r.plan ? { t: plansText(r, r.taken_at) ?? String(r.plan), go: r.plan === 'continue' } : null;
      const was = prev; const told = !isRep && hasValues(r);
      const delta = (k: string) => ({ k, from: num(was![k])!, to: num(r[k])!, ...band(k, num(r[k]), stepOf(k)) });
      const changes = told && was ? SETTING_KEYS.filter((k) => num(r[k]) !== null && num(was[k]) !== null && num(r[k]) !== num(was[k])).map(delta) : [];
      // temperature, reflected power and the actual pressures: only the reading where they left the usual range is news
      const crossed = told && was ? FLOOR_PARAMS.map((p) => p.key).filter((k) => !SETTING_KEYS.includes(k) && num(r[k]) !== null && num(was[k]) !== null && !!band(k, num(r[k]), stepOf(k)).out && !band(k, num(was[k]), stepOf(k)).out).map(delta) : [];
      if (told) prev = r;
      const params = told ? CHANGE_KEYS.flatMap((k) => { const v = num(r[k]); return v === null ? [] : [{ k, v }]; }) : undefined;
      const before = told && was ? ['temp', 'power', 'chamber'].flatMap((k) => { const v = num(was[k]); return v === null ? [] : [{ k, v }]; }) : undefined;
      out.push({ id: r.id, at: r.taken_at, type: isRep ? 'defect' : 'reading', by: byOf(r), lines, changes, crossed, defects, events, plan, photos: phOf(r.id), vals: { temp: num(r.temp), power: num(r.power) },
        params, metrics: told ? readingMetrics(params, before) : undefined,
        quiet: !isRep && !lines.length && !changes.length && !crossed.length && !defects.length && !events.length && (!plan || plan.go) });
    }
    for (const c of mb?.recipe_changes ?? []) if (c.at >= (cyc.start_at ?? '')) out.push({ id: `rc${c.at}`, at: c.at, type: 'recipe', by: c.by, changes: [], photos: [], quiet: false,
      lines: [{ t: `Recipe ${c.from ?? '—'} → ${c.to ?? '—'}`, tone: 'sky' }, ...(c.note ? [{ t: c.note, tone: 'quote' as const }] : [])] });
    // vacuum / leak tests (owner 20-12-2026): Pass / Fail, the 3 laps of +0.0010 Torr, leak rate; feed rows (0134) first, else leak_history
    const lt = feed?.leaks?.length ? feed.leaks : leaks;
    for (const t of lt) { const laps = ((t.laps ?? []) as unknown[]).map(Number).filter((x) => x > 0); const tot = num(t.total_s) ?? (laps.length ? laps.reduce((a, b) => a + b, 0) : null);
      const pass = t.result === 'pass';
      out.push({ id: `lk${t.id}`, at: t.at, type: 'leak', tag: t.phase === 'pre' ? 'Pre-Leak' : 'Post-Leak', by: t.by ?? null, changes: [], photos: [], quiet: false,
        badges: [{ t: pass ? 'Pass' : FAILED, tone: pass ? 'green' : 'red' }],
        // a Timed Δ test (0137) has no laps but an end pressure and its seconds: Δ Torr over the minutes
        lines: [{ t: `${t.phase === 'pre' ? 'Pre' : 'Post'}-leak ${!laps.length && t.end_torr != null && tot ? 'timed Δ' : '3-lap'} test${t.start_torr != null ? ` · start ${Number(t.start_torr).toFixed(4)} Torr` : ''}${!laps.length && t.end_torr != null ? ` → ${Number(t.end_torr).toFixed(4)} Torr` : ''}`, tone: pass ? undefined : 'red' },
          ...(laps.length ? [{ t: `Laps (+0.0010 Torr each): ${laps.map(secs).join(' · ')}${tot ? ` · total ${secs(tot)}` : ''}` }] : []),
          ...(!laps.length && t.end_torr != null && t.start_torr != null && tot ? [{ t: `Δ +${(Number(t.end_torr) - Number(t.start_torr)).toFixed(4)} Torr in ${Math.round(tot / 6) / 10} min · ${rateU(describeSaved(t as SavedTest).rate)} · ${pass ? 'holds vacuum' : 'vacuum does not hold'}`, tone: pass ? undefined : 'red' as const }] : []),
          ...(tot && laps.length ? [{ t: `Leak rate ≈ ${rateU(describeSaved(t as SavedTest).rate)} · ${pass ? 'holds vacuum' : 'vacuum does not hold'}`, tone: pass ? undefined : 'red' as const }] : []),
          ...(!pass ? [{ t: `${FAILED}: ${describeSaved(t as SavedTest).reason}`, tone: 'red' as const }] : []),
          ...(t.note ? [{ t: noteText(String(t.note)), tone: 'quote' as const }] : [])] }); }
    // an Admin corrected the result or answered a Final request (0149): who, why
    for (const o of feed?.overrides ?? []) if (o.kind === 'result_edit' || o.kind === 'final_approval') out.push({ id: `ov${o.id}`, at: o.at, type: 'edit', tag: o.kind === 'final_approval' ? 'Final approval' : undefined, by: o.by ?? null, changes: [], photos: [], quiet: false,
      lines: [{ t: o.kind === 'result_edit' ? `Edited by Admin · ${o.reason}` : o.field === 'approve' ? 'Final approved by Admin' : 'Kept for the next cycle by Admin' }, ...(o.kind === 'result_edit' && o.field ? [{ t: `Changed: ${o.field}` }] : [])] });
    // chamber prep, O₂, escalations, chamber open … (SOP steps, 0130) with the signer
    for (const g of feed?.stages ?? []) { const bad = g.result === 'fail'; const esc = /^(h2_run|oring|plasma_on|plasma_off|maintenance_transfer)$/.test(g.stage);
      const round = g.stage === 'o2_treatment' && g.data?.round ? ` · round ${g.data.round}${g.data.minutes ? ` (${g.data.minutes} min)` : ''}` : '';
      out.push({ id: `st${g.id}`, at: g.at, type: 'stage', tag: esc ? 'Escalation' : STAGE_TITLE[g.stage] ?? 'Chamber prep', by: g.by ?? null, changes: [],
        photos: ph.filter((x) => x.entity_type === 'cycle_stage' && x.entity_id === g.id), photoLabel: g.stage === 'chamber_open' ? 'Chamber open — lot condition' : g.stage === 'condition_check' ? 'Condition check' : undefined, quiet: false,
        badges: g.stage === 'condition_check' ? [{ t: bad ? 'Fail' : 'Pass', tone: bad ? 'red' : 'green' }] : esc ? [{ t: 'Escalation', tone: 'amber' }] : undefined,
        lines: [{ t: `${STAGE[g.stage] ?? g.stage}${round} · signed${g.by ? ` by ${g.by}` : ''}`, tone: bad ? 'red' : esc ? 'amber' : undefined }, ...(g.note ? [{ t: String(g.note), tone: 'quote' as const }] : [])] }); }
    if (clean) out.push({ id: 'clean', at: clean.at, type: 'clean', by: clean.by, changes: [], photos: [], quiet: false, badges: [{ t: 'Done', tone: 'green' }],
      lines: [{ t: `Cleaning checklist complete · ${clean.steps} step${clean.steps === 1 ? '' : 's'} signed${clean.by ? ` by ${clean.by}` : ''}` }] });
    // accidental stops / resumes and a shut-down that was resumed as the same cycle (segments, 0130 / 0134): downtime is not counted
    const segs = liveSegs ?? feed?.segments ?? [];
    segs.forEach((g, i) => { if (g.end_reason !== 'stop' || !g.end_at) return; const nx = segs[i + 1];
      const wasShut = /^Shut down/.test(String(g.note ?? ''));
      const fixed = (field: string, at: string) => ((feed?.overrides ?? []).some((o) => o.field === field && Date.parse(String(o.new_value)) === Date.parse(at))   // 0195
        ? [{ t: `${field.startsWith('pause') ? 'Pause' : 'Resume'} time edited by Admin`, tone: 'violet' as const }] : undefined);
      out.push({ id: `sp${g.seq}`, at: g.end_at, type: 'stop', tag: wasShut ? 'Shut down → resumed' : 'Methane stop', by: g.by ?? null, changes: [], photos: [], quiet: false, badges: fixed(`pause:${g.seq}`, g.end_at),
        lines: [{ t: wasShut ? 'Shut down early · same cycle resumed (no result made)' : 'Methane stopped (accidental stop)', tone: 'amber' }, ...(g.note ? [{ t: String(g.note), tone: 'quote' as const }] : []),
          { t: `Active methane so far ${hrs(segHours(segs.slice(0, i + 1), cyc.start_at, g.end_at, now))}` }] });
      if (nx) out.push({ id: `rs${nx.seq}`, at: nx.start_at, type: 'resume', by: nx.by ?? null, changes: [], photos: [], quiet: false, badges: fixed(`resume:${g.seq}`, nx.start_at),
        lines: [{ t: `Methane resumed · segment ${nx.seq}`, tone: 'sky' }, { t: `Downtime ${hrs((Date.parse(nx.start_at) - Date.parse(g.end_at)) / 3_600_000)} excluded from deposition hours` },
          ...(nx.resume_note ? [{ t: String(nx.resume_note), tone: 'quote' as const }] : [])] }); });
    for (const h of heat) out.push({ id: `ht${h.round}`, at: h.at, type: 'heat', tag: h.furnace ?? 'PE15', by: h.by ?? null, changes: [], photos: [], quiet: false,
      lines: [{ t: `Heat round ${h.round} · ${h.result === 'pass' ? 'stress removed' : 'stress remaining'}`, tone: h.result === 'pass' ? undefined : 'amber' }, ...(h.note ? [{ t: String(h.note), tone: 'quote' as const }] : [])] });
    // shut down (stage 1): reason, remark, the exact time (Back-dated by Admin when an admin set a past time), active methane hours, inside-chamber photos
    const back = (feed?.overrides ?? []).some((o) => o.field === 'shutdown_backdated');
    const moved = (feed?.overrides ?? []).some((o) => o.kind === 'shutdown_at' && !!shutAt && Date.parse(String(o.new_value)) === Date.parse(shutAt));   // 0189
    if (shutAt) out.push({ id: 'shutdown', at: shutAt, type: 'shutdown', by: name(cyc.shutdown_by), changes: [], photos: runPh.filter((p) => p.kind === 'shutdown'), photoLabel: 'Shutdown — inside chamber', quiet: false,
      badges: back || moved ? [...(back ? [{ t: 'Back-dated by Admin', tone: 'violet' as const }] : []), ...(moved ? [{ t: 'Shut-down time edited by Admin', tone: 'violet' as const }] : [])] : undefined,
      lines: [{ t: `Shut down · ${reasons[cyc.shutdown_reason_id] ?? mc?.shutdown_reason_id ?? 'reason not loaded'}`, tone: 'amber' }, ...(cyc.shutdown_note ? [{ t: String(cyc.shutdown_note), tone: 'quote' as const }] : []),
        { t: `Stopped at ${new Date(shutAt).toLocaleString('en-IN', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })} · active methane ${hrs(segHours(liveSegs ?? feed?.segments, cyc.start_at, shutAt, now))}` }] });
    // cycle result (stage 2 done): the summary and the result photos
    if (!running && cyc.end_at) { const gw = num(cyc.output_weight), wi = num(cyc.weight_entering);
      out.push({ id: 'result', at: cyc.end_at, type: 'result', by: null, changes: [], photos: resultOrder(runPh), quiet: false,
        lines: [{ t: `Cycle result · ${reasons[cyc.end_reason_id] ?? 'ended'}`, tone: 'sky' },
          { t: [num(cyc.avg_growth_rate) !== null ? `${Number(cyc.avg_growth_rate).toFixed(1)} µm/h` : null, num(cyc.net_height) !== null ? `net ${Number(cyc.net_height).toFixed(2)} mm` : null,
            num(cyc.avg_batch_height) !== null ? `avg height ${Number(cyc.avg_batch_height).toFixed(2)} mm` : null].filter(Boolean).join(' · ') || 'Heights on the result sheet' },
          { t: [wi !== null ? `in ${wi.toFixed(2)} ct` : null, gw !== null ? `out ${gw.toFixed(2)} ct` : null, (cells?.n ?? batch?.total_pieces) ? `${cells?.n || batch?.total_pieces} pcs` : null,
            num(cyc.run_hours) !== null ? `${hhmm(Number(cyc.run_hours))} run` : null].filter(Boolean).join(' · ') || '—' }] }); }
    return out.sort((x, y) => x.at.localeCompare(y.at));
  }, [rd, reps, ph, who, cyc, recipe, shutAt, reasons, mb?.recipe_changes, mb?.loaded_at, leaks, heat, feed, clean, now, running, cells, batch, chips, defectList]); // eslint-disable-line react-hooks/exhaustive-deps

  // the shared verdict calls a first, non-serious defect "normal"; on this page anything the floor reported is a reason to look
  const v = a.v.level === 'good' && a.health.length ? { level: 'watch' as const, reasons: a.health.map((h) => `${h.label}: ${h.last ?? '?'} pcs (last written ${ago(h.at, now)})`) } : a.v;
  const L = LEVEL[v.level];
  const lastBy = a.last ? byOf(a.last) : null;
  const pieces = cells?.n ? cells.inMachine : batch?.total_pieces ?? mb?.total_pieces ?? null;
  const ctIn = num(cyc.weight_entering) ?? num(batch?.total_weight);
  const startH = cells?.startH ?? num(cyc.avg_batch_height);
  const offSince = running && !shutAt ? stoppedSince(live) : null;
  const status = !running ? `Ended ${when(cyc.end_at)}${reasons[cyc.end_reason_id] ? ` · ${reasons[cyc.end_reason_id]}` : ''}` : shutAt ? `Shut down ${when(shutAt)} · waiting for result` : offSince ? `Stopped · methane off since ${when(offSince)}` : 'Growing';
  const photoCount = ph.length;
  // the feed: everything a person entered, the run's milestones and the high-signal events of the log
  const feedEntries = buildFeed({ human: entries, signal: sig, now, running: running && !shutAt, endAt: cyc.end_at ?? shutAt });
  const stage: Stage = !running ? 'stopped' : sig?.stage ?? (shutAt ? 'cooldown' : offSince ? 'stopped' : 'growth');
  // the run's batch as the Info panel of a photo says it: Pearl Exim code first
  const batchNo: string | null = batch?.batch_no ?? mb?.batch_no ?? null; const peNames = usePeNames([batchNo]);
  const batchShown = batchNo ? peText(peNames(batchNo, { kind: 'batch', machine: batch?.ident_machine ?? mb?.ident_machine ?? m.code, run: batch?.ident_run ?? mb?.ident_run ?? cyc.run_no, cycle: cyc.cycle_no, on: m.code })) : null;
  const infoOf = (e: Entry, p: Photo) => shotInfo(e, p, { code: m.code, batch: batchShown, who, label: keyLabel, unit: keyUnit });
  // Estimated Lot Height: growth hours only, at the rate of this machine's last completed cycle
  const growthH = plc ? plc.growth_h : a.hours;
  const est = running ? estimateHeight({ startMm: startH, growthH, runs, cycle: cyc }) : null;
  const rated = est?.run ?? (running ? null : lastRate(runs, cyc)?.run ?? null);
  const counts = feedCounts(feedEntries);
  const many = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

  return (
    <div className="space-y-4">
      {/* quick buttons on top (owner 20-12-2026): the result sheet and the maintenance history without scrolling past the last-10 chart */}
      <QuickLinks m={m} batchNo={batch?.batch_no ?? mb?.batch_no ?? null} />
      {/* the pinned run card: what is running, how far it is, is it healthy, what the floor plans; an ended run shows its result */}
      <Card>
        <p className="flex flex-wrap items-center gap-2"><span className="flex min-w-0 text-xl">{batch?.batch_no ?? mb?.batch_no ? <PeCode no={batch?.batch_no ?? mb?.batch_no} hint={{ kind: 'batch', machine: batch?.ident_machine ?? mb?.ident_machine ?? m.code, run: batch?.ident_run ?? mb?.ident_run ?? cyc.run_no, cycle: cyc.cycle_no, on: m.code }} serial={false} /> : <BatchName machine={m.code} run={run} asTitle />}</span>
          <span className="rounded-lg bg-slate-500/10 px-2.5 py-1 text-sm font-semibold leading-none text-slate-800">{cyc.cycle_no < 0 ? 'Failed start' : `Cycle ${cyc.cycle_no}`}</span>
          {pick && runs.length > 1 && <label className="ml-auto flex items-center gap-1 text-xs text-slate-600 print:hidden">Last 10 runs
            <select value={cyc.id} onChange={(e) => pick(e.target.value)} className="h-9 max-w-[8.5rem] rounded-lg border border-slate-300 bg-white px-1 text-sm text-slate-900">
              {runs.slice(0, 11).map((c) => <option key={c.id} value={c.id}>{(c.run_no && batchName(m.code, c.run_no)) || c.kodllin_job_no || day(c.start_at)} · C{c.cycle_no}</option>)}</select></label>}</p>
        <p className={`mt-1 text-base font-semibold ${(shutAt || offSince) && running ? 'text-amber-800' : ''}`}>{status}{running && !shutAt && a.hours !== null ? <span className="font-normal text-slate-600"> · {hhmm(a.hours)}{plcGrowth ? <PlcMark /> : null}</span> : null}</p>
        {a.hours !== null && a.pr.typical && running && <div className="mt-2">
          <div className="h-2 rounded-full bg-slate-500/15"><div className={`h-2 rounded-full ${shutAt ? 'bg-amber-500' : 'bg-sky-600'}`} style={{ width: `${a.pr.pct ?? 0}%` }} /></div>
          <p className="mt-1 flex justify-between text-xs text-slate-600"><span>{hhmm(a.hours)} of about {hhmm(a.pr.typical)}</span>{!shutAt && a.pr.endAt && <span>usual end ~{day(a.pr.endAt)}</span>}</p></div>}
        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
          <Fact k="Started" wide={!!startTime}>{startTime ?? when(cyc.start_at)}</Fact>
          <Fact k="Recipe">{hidden ? 'Locked' : recipe ?? mb?.recipe ?? '—'}</Fact>
          <Fact k="Pieces">{pieces ?? '—'}{ctIn ? ` · ${ctIn.toFixed(2)} ct` : ''}</Fact>
          <Fact k="Last reading">{a.last ? `${ago(a.last.taken_at, now)}${lastBy ? ` · ${lastBy}` : ''}` : 'none yet'}</Fact>
          {running && m.cycle?.id === cyc.id && !plc && <Fact k="Deposition">{hhmm(a.hours ?? 0)} active</Fact>}
          {plc && <Fact k="Run hours, from the machine" wide>{hhmm(plc.growth_h)} growth · {hhmm(plc.treatment_h)} treatment · {hhmm(plc.total_h)} total<PlcMark /></Fact>}
          {running && base !== null && <Fact k="Usual growth">{base.toFixed(1)} µm/h (last {usual?.n} runs)</Fact>}
        </dl>
        {running && !shutAt && <div className={`mt-3 rounded-xl p-3 ${L.c}`} role="status">
          <p className="flex items-center gap-2 font-semibold"><span className={`h-2.5 w-2.5 rounded-full ${L.d}`} aria-hidden />{L.t}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">{v.reasons.slice(0, 3).map((x) => <li key={x}>{x}</li>)}</ul>
          {v.reasons.length > 3 && <p className="mt-1 text-xs">+{v.reasons.length - 3} more in Concerns below</p>}</div>}
        {!running && <ResultCard m={m} cyc={cyc} base={base} batchNo={batch?.batch_no ?? mb?.batch_no ?? null} batch={batchShown} photos={resultOrder(runPh)} urls={urls} full={full} look={look} plc={plc} />}
        {running && a.planned && !m.handover && <p className="mt-2 rounded-xl bg-slate-500/10 p-3 text-sm text-slate-900"><b>Floor plan:</b> {plansText(a.planned, a.planned.taken_at)}
          <span className="block text-xs">{when(a.planned.taken_at)}{byOf(a.planned) ? ` · ${byOf(a.planned)}` : ''}</span></p>}
      </Card>
      {live && !look && <HandoverCard m={m} act />}
      {/* owner 22-12-2026: all the floor work in one block right under the run card: the first action big, the rest as rows (owner: none) */}
      {!look && <Work m={m} actions={actions} go={go} onFloor={onFloor} />}
      {holder}

      <div data-kb-top className="under-bar sticky z-10 -mx-1 space-y-1 bg-[var(--app-bg)] px-1 py-1 print:static">
      <div role="tablist" aria-label="Run page" className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 p-1 shadow-sm ring-1 ring-slate-900/5 print:hidden">
        {([['story', 'Run Feed', feedEntries.length], ['params', 'Parameters', a.vals.length], ['photos', 'Photos', photoCount]] as [Tab, string, number | null][]).map(([k, label, n]) =>
          <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`min-h-12 rounded-xl px-0.5 text-[12.5px] font-semibold leading-tight ${tab === k ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-900/10' : 'text-slate-600'}`}>
            {label}{n !== null && <span className="block text-[11px] font-normal tabular-nums">{n}</span>}</button>)}
      </div>
        {tab === 'story' && <VitalStrip stage={STAGE_WORD[stage]} hours={growthH} treatment={plc?.treatment_h ?? 0} plc={!!plc} est={est}
          source={rated ? `${(rated.run_no && batchName(m.code, rated.run_no)) || rated.kodllin_job_no || day(rated.start_at)} · cycle ${rated.cycle_no}` : ''} {...health(feedEntries)} count={counts.alerts + counts.defects} />}
      </div>

      {tab === 'story' && <div role="tabpanel" aria-label="Run Feed" className="space-y-5">
        {cyc.start_at && <button type="button" onClick={() => setTimeline(true)} aria-label={`Run Timeline & Changes · ${many(counts.edits, 'edit')} · ${many(counts.alerts, 'alert')} · ${many(counts.defects, 'defect')}. Open`} className="press surface flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left print:hidden">
          {/* one line: a phone drops the words it can do without */}
          <span className="min-w-0 truncate text-xs sm:text-[13px]"><b className="font-semibold text-slate-900"><span className="max-sm:hidden">Run </span>Timeline<span className="max-sm:hidden"> &amp; Changes</span></b><span className="text-slate-600"> · {many(counts.edits, 'edit')} · {many(counts.alerts, 'alert')} · {many(counts.defects, 'defect')}</span></span>
          <span className="shrink-0 text-xs font-semibold text-slate-900 sm:text-[13px]">Open ›</span></button>}
        {timeline && cyc.start_at && <RunTimeline entries={feedEntries} readings={a.vals} signal={sig} segments={liveSegs ?? feed?.segments ?? []} startAt={cyc.start_at} endAt={cyc.end_at ?? shutAt}
          now={now} machineId={m.id} who={person?.personId ?? null} label={keyLabel} unit={keyUnit} urls={urls} full={full} code={m.code} infoOf={infoOf}
          height={startH !== null ? { startMm: startH, rate: est?.rate ?? lastRate(runs, cyc)?.rate ?? null } : null} hoursNow={growthH} treatmentNow={plc?.treatment_h ?? null} close={() => setTimeline(false)} />}

        <Section title="Run Feed" action={<span className="text-xs text-slate-600">newest first</span>}>
          <RunFeed entries={feedEntries} running={running && !shutAt} now={now} urls={urls} full={full} code={m.code} label={keyLabel} unit={keyUnit} infoOf={infoOf}
            source={{ machineId: m.id, who: person?.personId ?? null, connected: !!sig?.connected }} /></Section>

        <Section title="Concerns">
          {a.health.length || a.events.length ? <ul className="surface divide-y divide-slate-500/10">
            {a.health.map((h) => <li key={h.key} className="flex items-center justify-between gap-2 p-3">
              <div><p className={`font-semibold ${h.serious ? 'text-red-800' : 'text-amber-800'}`}>{h.label}</p>
                <p className="text-xs text-slate-600">first {when(h.firstAt)} · written {h.times}× · last {ago(h.at, now)}</p></div>
              <p className="text-right tabular-nums"><span className="text-lg font-semibold">{h.last ?? '?'}</span><span className="text-xs text-slate-600"> pcs</span>
                {h.growing && <span className="block text-xs font-semibold text-amber-800">was {h.first}</span>}</p></li>)}
            {a.events.slice(0, 4).map((e, i) => <li key={`e${i}`} className="flex justify-between gap-2 p-3 text-sm"><span className="font-semibold text-amber-800">{e.label}</span><span className="text-xs text-slate-600">{when(e.at)}{name(e.by) ? ` · ${name(e.by)}` : ''}</span></li>)}
            {(a.v.level === 'good' ? [] : a.v.reasons).filter((x) => !a.health.some((h) => x.startsWith(h.label))).slice(0, 3).map((x) => <li key={x} className="p-3 text-sm text-amber-800">{x}</li>)}
          </ul> : <p className="surface p-3 text-sm text-emerald-800">No defects or machine problems written in this run.</p>}
        </Section>

        <Section title="About this run">
          <dl className="surface divide-y divide-slate-500/10 text-sm">
            <Line k="Batch"><PeCode no={batch?.batch_no ?? mb?.batch_no} hint={{ kind: 'batch', machine: batch?.ident_machine ?? mb?.ident_machine ?? m.code, run: batch?.ident_run ?? mb?.ident_run ?? cyc.run_no, cycle: cyc.cycle_no }} /></Line>
            <Line k="Growth">{cyc.cycle_no > 1 ? `Regrowth no. ${cyc.cycle_no - 1} (cycle ${cyc.cycle_no})` : 'First growth (cycle 1)'}</Line>
            <Line k="Pieces in machine">{pieces ?? '—'}{cells?.n && cells.inMachine !== cells.n ? ` (${cells.n - cells.inMachine} taken out of ${cells.n})` : ''}</Line>
            <Line k="Carats in">{ctIn ? `${ctIn.toFixed(2)} ct${pieces ? ` · ${(ctIn / pieces).toFixed(3)} ct a piece` : ''}` : '—'}</Line>
            <Line k="Start height">{startH !== null ? `${startH.toFixed(2)} mm (average)` : '—'}</Line>
            <Line k="Seed">{batch?.seed_size ? `${batch.seed_size} mm${batch.seed_make ? ` · ${batch.seed_make}` : ''}` : '—'}</Line>
            <Line k="Recipe">{hidden ? 'Locked' : recipe ?? mb?.recipe ?? '—'}{(mb?.recipe_changes?.length ?? 0) > 0 ? ` · changed ${mb!.recipe_changes!.length}×` : ''}</Line>
            <Line k="Moly">{[batch?.no_of_moly, batch?.moly_stacking_text].filter(Boolean).join(' · ') || '—'}</Line>
            {(batch?.holder_size || batch?.deposition_area_pct) && <Line k="Holder">{[batch?.holder_size, batch?.deposition_area_pct ? `area ${batch.deposition_area_pct}%` : null].filter(Boolean).join(' · ')}</Line>}
            <Line k="Started">{when(cyc.start_at)}{cyc.started_by_name ? ` · ${cyc.started_by_name}` : ''}</Line>
          </dl>
        </Section>

        {done.length > 0 && <Section title={`${m.code}'s last ${done.length} runs`}>
          <div className="surface p-3">
            <ul className="space-y-1.5">{done.map((c) => { const max = Math.max(1, ...done.map((x) => goodRate(x) ?? 0)); const g = num(c.avg_growth_rate); const odd = g !== null && goodRate(c) === null;
              return <li key={c.id} className="grid grid-cols-[5.5rem_1fr_2.75rem] items-center gap-2 text-xs">
                <span className="truncate">{(c.run_no && batchCode(m.code, c.run_no)) || c.kodllin_job_no || day(c.start_at)} · C{c.cycle_no}</span>
                <span className="min-w-0"><span className="block h-2.5 rounded-full bg-slate-500/15"><span className="block h-2.5 rounded-full bg-sky-600" style={{ width: `${((goodRate(c) ?? 0) / max) * 100}%` }} /></span>
                  <span className="block truncate text-slate-600">{num(c.run_hours) ? hhmm(num(c.run_hours)) : '—:—'} · {odd ? <b className="font-semibold text-amber-800">{(num(c.run_hours) ?? 99) < 10 ? 'too short to count' : 'growth to check'}</b> : reasons[c.end_reason_id] ?? 'end reason not written'}</span></span>
                <span className={`text-right tabular-nums ${odd ? 'text-slate-500 line-through' : ''}`}>{g !== null ? g.toFixed(1) : '—'}</span></li>; })}</ul>
            <p className="mt-2 text-xs text-slate-600">Bar and number: growth in µm an hour, newest run first.{base !== null && ` Usual ${base.toFixed(1)}: the middle one of the runs of 10 h or more.`}</p>
          </div>
        </Section>}

      </div>}
      {chart && <ParamChart p={chart} plc={logOf(chart.plc)} readings={a.vals} startAt={cyc.start_at} byOf={byOf} onClose={() => setChart(null)} />}

      {tab === 'params' && <div role="tabpanel" aria-label="Parameters" className="space-y-5">
        <Section title="Now, and since the start" action={a.last && <span className="text-xs text-slate-600">{when(a.last.taken_at)}</span>}>
          {a.vals.length ? <ul className="surface divide-y divide-slate-500/10">
            {FLOOR_PARAMS.map((p) => { const r = a.rows.find((x) => x.key === p.key); if (!r) return null;
              const set = 'set' in p ? num(a.last?.[p.set]) : null; const moved = r.start !== null && r.now !== null && r.now !== r.start;
              return <li key={p.key}><button type="button" onClick={() => setChart({ ...p, plc: PLC_PARAMS.find((x) => x.manual === p.key)?.key })} aria-label={`${p.label}: open the detailed chart`}
                className="press grid w-full grid-cols-[1fr_auto] items-center gap-x-3 p-3 text-left">
                <div className="min-w-0">
                  <p className="text-xs text-slate-600">{p.label}{set !== null ? ` · set ${fmtN(set)}` : ''}</p>
                  <p className={`text-xl font-semibold tabular-nums ${r.out ? 'text-amber-800' : ''}`}>{r.now !== null ? fmtN(r.now) : '—'}<span className="text-xs font-normal text-slate-600"> {p.unit}</span>
                    {moved && <span className="ml-2 text-xs font-medium text-slate-700">{r.now! > r.start! ? '▲' : '▼'} from {fmtN(r.start!)}</span>}</p>
                  <p className="text-xs text-slate-600">{r.changes ? `changed ${r.changes}×` : 'not changed'}{r.lo !== null && r.hi !== null && r.lo !== r.hi ? ` · ${fmtN(r.lo)}–${fmtN(r.hi)} in this run` : ''}{r.band ? ` · usual ${fmtN(r.band.lo)}–${fmtN(r.band.hi)}` : ''}</p>
                  {r.out && <p className="text-xs font-semibold text-amber-800">{r.out === 'high' ? 'Above' : 'Below'} this machine&apos;s usual</p>}</div>
                <span className="flex items-center gap-1"><Spark values={r.series} /><span aria-hidden className="text-slate-400">›</span></span></button></li>; })}
          </ul> : <p className="surface p-3 text-sm text-slate-700">No reading with values in this run yet.</p>}
          {a.vals.length > 0 && <p className="mt-1 px-1 text-xs text-slate-600">Tap a parameter for its full chart and reading log.</p>}
          {a.log.missing.length > 0 && <p className="mt-1 px-1 text-xs text-amber-800">Never written in this run: {a.log.missing.join(', ')}</p>}
        </Section>

        {logged.length > 0 && <Section title="Machine log" action={<span className="text-xs text-slate-600">latest · tap for the chart</span>}>
          <ul className="surface grid grid-cols-2 gap-px overflow-hidden">
            {logged.map((p) => { const last = logOf(p.key).at(-1)!; return <li key={p.key}><button type="button" aria-label={`${p.label}: open the machine log chart`}
              onClick={() => setChart({ key: p.manual ?? p.key, label: p.label, unit: p.unit, set: p.manual === 'chamber' || p.manual === 'plenum' ? `${p.manual}_set` : undefined, plc: p.key })} className="press block min-h-14 w-full p-3 text-left">
              <span className="block text-xs text-slate-600">{p.label}</span>
              <span className="text-base font-semibold tabular-nums">{fmtN(Math.round(last.avg * 100) / 100)}<span className="text-xs font-normal text-slate-600"> {p.unit}</span></span></button></li>; })}
          </ul>
        </Section>}

        <Section title="Changes made in this run" action={<span className="text-xs text-slate-600">power, set points, gases</span>}>
          {entries.some((e) => e.changes.length || e.type === 'recipe') ? <ul className="surface divide-y divide-slate-500/10">
            {[...entries].reverse().filter((e) => e.changes.length || e.type === 'recipe').map((e) => <li key={e.id} className="p-3">
              <p className="text-xs text-slate-600">{when(e.at)}{e.by ? ` · ${e.by}` : ''}</p>
              <div className="mt-1 flex flex-wrap gap-1.5">{e.type === 'recipe' ? <Chip tone="sky">{e.lines[0].t}</Chip>
                : e.changes.map((c) => <Chip key={c.k}>{keyLabel(c.k)} {fmtN(c.from)} → <b>{fmtN(c.to)}</b>{keyUnit(c.k) ? ` ${keyUnit(c.k)}` : ''}</Chip>)}</div>
            </li>)}</ul>
            : <p className="surface p-3 text-sm text-slate-700">Nobody changed power, a set point or the gas in this run.</p>}
        </Section>

        <Section title="How well it is logged">
          <div className="surface space-y-1 p-3 text-sm">
            <p><b className="tabular-nums">{a.log.count}</b> readings in {Math.round(a.log.hours)} h{a.log.every ? ` · one every ${a.log.every.toFixed(1)} h` : ''}</p>
            <p className={a.log.longestGapH > 6 ? 'text-amber-800' : ''}>Longest gap {a.log.longestGapH.toFixed(1)} h{a.log.gapFrom ? ` (from ${when(a.log.gapFrom)})` : ''}</p>
            {a.vals.length > 0 && (() => { const p3 = a.vals.filter((r) => phOf(r.id).length >= 3).length, ob = a.vals.filter((r) => r.observation).length;
              return <p className={p3 < a.vals.length || ob < a.vals.length ? 'text-amber-800' : ''}>With 3 photos: {p3} of {a.vals.length} · with an observation: {ob} of {a.vals.length}</p>; })()}
            {(() => { const t = Object.entries(a.vals.reduce<Record<string, number>>((o, r) => { const k = byOf(r) ?? 'Unknown'; o[k] = (o[k] ?? 0) + 1; return o; }, {})).sort((x, y) => y[1] - x[1]);
              return t.length ? <p className="text-slate-600">By: {t.map(([n, c]) => `${n} ${c}`).join(' · ')}</p> : null; })()}
          </div>
        </Section>
      </div>}

      {tab === 'photos' && <div role="tabpanel" aria-label="Photos" className="space-y-5">
        <Photos entries={entries} machPh={machPh} who={who} urls={urls} full={full} code={m.code} now={now} infoOf={infoOf} />
      </div>}

      {!!m.pending && <p className="rounded-lg bg-slate-500/10 p-2 text-xs text-slate-900">{m.pending} entr{m.pending > 1 ? 'ies' : 'y'} on this phone not synced yet.</p>}
    </div>);
}

const TYPE = { reading: { t: 'Reading', c: 'bg-slate-500/10 text-slate-800' }, defect: { t: 'Defect report', c: 'bg-red-500/10 text-red-800' }, start: { t: 'Start', c: 'bg-emerald-500/10 text-emerald-800' },
  shutdown: { t: 'Shut down', c: 'bg-amber-400/15 text-amber-900' }, recipe: { t: 'Recipe', c: 'bg-sky-500/10 text-sky-900' },
  leak: { t: 'Leak test', c: 'bg-violet-500/10 text-violet-900' }, heat: { t: 'PE15', c: 'bg-amber-400/15 text-amber-900' },
  stage: { t: 'Chamber prep', c: 'bg-sky-500/10 text-sky-900' }, stop: { t: 'Methane stop', c: 'bg-amber-400/15 text-amber-900' }, resume: { t: 'Resume', c: 'bg-emerald-500/10 text-emerald-800' },
  result: { t: 'Cycle result', c: 'bg-sky-500/10 text-sky-900' }, milestone: { t: 'Machine', c: 'bg-emerald-500/10 text-emerald-800' }, episode: { t: 'Machine', c: 'bg-amber-400/15 text-amber-900' }, load: { t: 'Loading', c: 'bg-slate-500/10 text-slate-800' }, clean: { t: 'Cleaning', c: 'bg-emerald-500/10 text-emerald-800' }, edit: { t: 'Admin edit', c: 'bg-violet-500/10 text-violet-900' } } as const;
/** photos by day, then by moment (start, each reading, each defect report, shut down), with the time and who took them */
function Photos({ entries, machPh, who, urls, full, code, now, infoOf }: { infoOf: (e: Entry, p: Photo) => PhotoInfo; entries: Entry[]; machPh: Photo[]; who: Record<string, string>; urls: Record<string, string>; full: Record<string, string>; code: string; now: number }) {
  const withPh = [...entries].reverse().filter((e) => e.photos.length);
  const days = withPh.reduce<{ k: string; at: string; e: Entry[] }[]>((o, e) => { const k = dayKey(e.at); const g = o.find((x) => x.k === k); if (g) g.e.push(e); else o.push({ k, at: e.at, e: [e] }); return o; }, []);
  const machine = (p: Photo): PhotoInfo => ({ title: 'Machine photo', at: p.taken_at, by: p.created_by ? who[p.created_by] : null, machine: code, details: [{ k: 'View', v: photoCaption({ kind: p.kind }) }] });
  const grid = (ps: Photo[], label: string, info: (p: Photo) => PhotoInfo) => <div className="grid grid-cols-3 gap-2">{ps.map((p) => <Shot key={p.id} p={p}><PhotoView info={info(p)} src={urls[p.storage_path]} full={full[p.storage_path]} path={p.storage_path} lazy alt={`${code} ${isResult(p.kind) ? photoCaption({ kind: p.kind }) : label} ${when(p.taken_at)}`} className="block aspect-square w-full" /></Shot>)}</div>;
  if (!withPh.length && !machPh.length) return <p className="surface p-3 text-sm text-slate-700">No photos in this run yet.</p>;
  return <>
    {days.map((g) => <section key={g.k} aria-label={`Photos ${dayName(g.at, now)}`} className="space-y-2">
      <h3 className="px-1 text-sm font-semibold text-slate-700">{dayName(g.at, now)}</h3>
      {g.e.map((e) => { const by = e.by ?? (e.photos[0]?.created_by ? who[e.photos[0].created_by] : null);
        return <div key={e.id} className="surface space-y-2 p-3">
          <p className="flex flex-wrap items-center gap-x-2 text-xs text-slate-600"><span className={`rounded px-1.5 py-0.5 font-semibold ${TYPE[e.type].c}`}>{e.photoLabel ?? (e.type === 'start' || e.type === 'load' ? 'Plotting' : e.type === 'result' ? 'Cycle result' : entryTitle({ type: e.type }))}</span>
            <span className="tabular-nums">{clock(e.at)}</span>{by && <span>· {by}</span>}<span className="ml-auto">{e.photos.length} photo{e.photos.length > 1 ? 's' : ''}</span></p>
          {e.lines.find((l) => l.tone === 'quote') && <p className="text-sm text-slate-800">“{e.lines.find((l) => l.tone === 'quote')!.t}”</p>}
          {grid(e.photos, e.photoLabel ?? entryTitle({ type: e.type }), (p) => infoOf(e, p))}</div>; })}
    </section>)}
    {machPh.length > 0 && <section aria-label="Machine photos" className="space-y-2"><h3 className="px-1 text-sm font-semibold text-slate-700">The machine</h3>
      <div className="surface p-3">{grid(machPh, 'machine', machine)}</div></section>}
  </>;
}

// batchNo: the run's own batch, so the Result sheet stays after the cycle ends and the machine is free (owner 19-12-2026)
// owner 20-12-2026: Result sheet + Maintenance history are quick buttons on top; the owner gets no "Work on this machine" heading or Floor screen
function Work({ m, actions, go, onFloor }: { m: Machine; actions: Act[]; go: (v: View) => void; onFloor: () => void }) {
  const { person, boot, can } = useSession();
  if (isOwner(person, boot)) return null;
  // stop / resume methane here too (owner 24-12-2026: it stood only on the floor screen): a stopped run shows Resume first
  const stopped = !!stoppedSince(m.cycle); const sr = !!person && actions.length > 0 && m.state === 'operational' && !!m.cycle && !m.cycle.shutdown_at && can('floor.end_cycle') ? <StopResume m={m} stopped={stopped} /> : null;
  return <Section title="Work on this machine">
    {stopped && sr && <div className="mb-3">{sr}</div>}
    {actions[0] && <div className="mb-2"><Button big full onClick={() => go(actions[0].view)}>{actions[0].label}</Button></div>}
    <List>{actions.slice(1).map((x) => <Row key={x.label} onClick={() => go(x.view)} lead={<ActIcon k={x.ic ?? 'floor'} />} title={x.label} sub={x.sub} />)}
      <Row onClick={onFloor} lead={<ActIcon k="floor" />} title="Floor screen" sub="The machine as the floor sees it" /></List>
    {!stopped && sr && <div className="mt-2">{sr}</div>}
  </Section>;
}
/** the run page before its rows arrive (owner 21-12-2026): the primary action, quick links, the run header from the floor snapshot, the work,
 *  and a slim loader where the Run Feed will be */
function RunShell({ m, actions, go, onFloor, holder }: { m: Machine; holder?: React.ReactNode; actions: Act[]; go: (v: View) => void; onFloor: () => void }) {
  const [now] = useState(() => Date.now());   // the shell shows for a moment: one clock read
  const hidden = useRecipesHidden();
  const tel = useTelemetry(useSession().person?.personId); const plc = plcOf(tel.list, m.cycle?.id);
  const run = batchTag(m.batch, m.code)?.run ?? m.cycle?.run_no ?? null; const h = m.cycle ? plc?.growth_h || depositionHours(m.cycle, now) : null;
  return <div className="space-y-4">
    <QuickLinks m={m} batchNo={m.batch?.batch_no ?? null} />
    <Card>
      <p className="flex flex-wrap items-center gap-2"><span className="flex min-w-0 text-xl">{m.batch?.batch_no ? <PeCode no={m.batch.batch_no} hint={batchHint(m.batch, m)} serial={false} now /> : <BatchName machine={m.code} run={run} asTitle />}</span>
        {m.cycle && <span className="rounded-lg bg-slate-500/10 px-2.5 py-1 text-sm font-semibold leading-none text-slate-800">Cycle {m.cycle.cycle_no}</span>}</p>
      <p className={`mt-1 text-base font-semibold ${m.cycle?.shutdown_at ? 'text-amber-800' : ''}`}>{m.cycle?.shutdown_at ? `Shut down ${when(m.cycle.shutdown_at)} · waiting for result` : machineStatusLabel(m)}
        {m.cycle && !m.cycle.shutdown_at && h !== null ? <span className="font-normal text-slate-600"> · {hhmm(h)}{plc?.growth_h ? <PlcMark /> : null}</span> : null}</p>
      {m.cycle && <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
        <Fact k="Started" wide><StartTime m={m} /></Fact>
        {m.cycle.shutdown_at && <Fact k="Shut down" wide><ShutdownEdit m={m} /></Fact>}
        <div className="col-span-2 min-w-0 empty:hidden"><PauseEdit m={m} /></div>
        <Fact k="Recipe">{hidden ? 'Locked' : m.batch?.recipe ?? '—'}</Fact>
        <Fact k="Pieces">{m.batch?.total_pieces ?? '—'}{m.cycle.weight_entering ? ` · ${Number(m.cycle.weight_entering).toFixed(2)} ct` : ''}</Fact>
        <Fact k="Last reading">{m.last_reading ? ago(m.last_reading.taken_at, now) : 'none yet'}</Fact></dl>}
    </Card>
    <Work m={m} actions={actions} go={go} onFloor={onFloor} />
    {holder}
    <div role="status" aria-live="polite" className="surface flex items-center gap-3 p-3 text-sm text-slate-600">
      <span aria-hidden className="h-2 w-16 animate-pulse rounded-full bg-slate-500/20" />Loading the Run Feed…</div>
  </div>;
}
/** compact Result sheet + Maintenance history buttons near the top of /machine (every role that sees the run page) */
export function QuickLinks({ m, batchNo }: { m: Machine; batchNo: string | null }) {
  const cls = 'press inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-white px-3 text-sm font-semibold text-slate-800 ring-1 ring-slate-900/10';
  return <div className="flex gap-2 print:hidden" aria-label="Quick links">
    {batchNo && <Link href={`/result?q=${encodeURIComponent(batchNo)}`} className={cls}><span aria-hidden>📋</span>Result sheet</Link>}
    <Link href={`/maintenance?machine=${m.code}`} className={cls}><span aria-hidden>🛠</span>Maintenance history</Link>
    {m.cycle && <Link href={`/labels/start?code=${encodeURIComponent(m.code)}`} className={cls}><span aria-hidden>🏷</span>Start label</Link>}
  </div>;
}

/** an ended run's pinned result card (owner 19/20-12-2026): growth vs the last-10 baseline, ct/hr, deposition hours, moly height spread,
 *  Growth-side / Seed-side / Sheet photos (photos saved before the slots of 23-12-2026: by the order taken), the height grid and Print (owner 20-12-2026: no WhatsApp copy, the run is inspected in the app) */
function ResultCard({ m, cyc, base, batchNo, batch, photos, urls, full, look, plc }: { plc: PlcHours | null; /** as the photo's Info panel says it */ batch: string | null; look: boolean; m: Machine; cyc: any; base: number | null; batchNo: string | null; photos: Photo[];
  urls: Record<string, string>; full: Record<string, string> }) {
  const mine = (r: any) => (r === undefined ? undefined : (r?.cycles ?? []).find((x: any) => x.cycle_id === cyc.id) ?? null); const seen = memGet<any>(`batch_result:${batchNo}`);   // heights at once when seen before
  const [c, setC] = useState<any>(() => mine(seen) ?? undefined); const [cells, setCells] = useState<EditCell[]>(() => seen?.cells ?? []); const [again, setAgain] = useState(0);
  useEffect(() => {
    let stop = false; if (!batchNo) return;
    void supabase().rpc('batch_result', { p_q: batchNo }).then(({ data }) => {
      if (stop) return; if (data) memItem(`batch_result:${batchNo}`, data); setCells((data as any)?.cells ?? []); setC(mine(data ?? null)); });
    return () => { stop = true; };
  }, [batchNo, cyc.id, again]);
  const hs = heightGrid(c?.heights, cells); const fin = hs.map((x) => x.h).filter((x): x is number => x !== null);
  const spread = fin.length > 1 ? Math.max(...fin) - Math.min(...fin) : null;
  const hours = num(c?.run_hours) ?? num(cyc.run_hours); const um = num(c?.growth_rate) ?? num(cyc.avg_growth_rate);
  const gain = gainCt(cyc) ?? (num(c?.final_wt) !== null && num(c?.initial_wt) !== null ? num(c.final_wt)! - num(c.initial_wt)! : null);
  const ctHr = gain !== null && hours ? gain / hours : null;
  const f = (x: number | null, d: number, u: string) => (x !== null ? `${x.toFixed(d)}${u}` : '—');
  return <div className="mt-3 space-y-3 rounded-xl bg-slate-500/10 p-3" aria-label="Result">
    {c && !look && <ResultState c={c} cells={cells} onSaved={() => setAgain((n) => n + 1)} />}
    {look && cyc.status === 'completed' && <ResultBy cycleId={cyc.id} />}
    <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
      <Fact k="Growth">{f(um, 1, ' µm/h')}{um !== null && base !== null ? <span className={`ml-1 text-xs ${um >= base ? 'text-emerald-800' : 'text-amber-800'}`}>{um >= base ? '▲' : '▼'} vs {base.toFixed(1)}</span> : null}</Fact>
      <Fact k="Carats">{f(gain, 2, ' ct')} · {f(ctHr, 3, ' ct/hr')}</Fact>
      <Fact k="Deposition">{hours !== null ? `${hhmm(hours)} active` : '—'}{hours !== null && plc?.growth_h && Math.abs(hours - plc.growth_h) < 0.02 ? <PlcMark /> : null}</Fact>
      <Fact k="Moly height spread">{f(spread, 2, ' mm')}</Fact>
    </dl>
    {photos.length > 0 && <div className="grid grid-cols-3 gap-1.5">{photos.map((p, i) => { const side = p.kind !== 'result' ? photoCaption({ kind: p.kind }) : ['Growth side', 'Seed side'][i] ?? 'Result'; return <figure key={p.id}>
      <PhotoView info={{ title: side, process: 'Cycle result', at: p.taken_at, machine: m.code, batch, details: [{ k: 'Cycle', v: String(cyc.cycle_no) }, { k: 'Growth', v: f(um, 1, ' µm/h') }, { k: 'Carats', v: f(gain, 2, ' ct') }, { k: 'Deposition', v: hours !== null ? `${hhmm(hours)} active` : '—' }] }}
        src={urls[p.storage_path]} full={full[p.storage_path]} path={p.storage_path} lazy alt={`${m.code} ${side}`} className="block aspect-square w-full" />
      <figcaption className="text-center text-[11px] text-slate-600">{side}</figcaption></figure>; })}</div>}
    {hs.length > 0 && <div className="grid grid-cols-6 gap-1 text-center text-[11px] tabular-nums" aria-label="Height grid">{hs.map(({ key, no, h }) =>
      <span key={key} className="min-w-0 rounded bg-slate-500/10 px-0.5 py-1 text-slate-800"><span className="block truncate text-slate-500">{no}</span>{h !== null ? h.toFixed(2) : '—'}</span>)}</div>}
    {c === undefined && batchNo && <p className="text-xs text-slate-600">Loading heights…</p>}
    <div className="flex flex-wrap gap-2 print:hidden">
      <button type="button" onClick={() => print()} className="press h-10 rounded-xl bg-white px-3 text-sm font-semibold text-slate-800 ring-1 ring-slate-900/10">Print</button>
      {batchNo && <Link href={`/result?q=${encodeURIComponent(batchNo)}`} className="press inline-flex h-10 items-center rounded-xl bg-white px-3 text-sm font-semibold text-slate-900 ring-1 ring-slate-900/10">Result sheet →</Link>}
      <Link href={`/labels/packet?cycle=${cyc.id}`} className="press inline-flex h-10 items-center rounded-xl bg-white px-3 text-sm font-semibold text-slate-800 ring-1 ring-slate-900/10">{cyc.output_type === 'pieces' ? 'Print packet label' : 'Print chocolate label'}</Link>
    </div>
  </div>;
}

function Chip({ children, tone }: { children: React.ReactNode; tone?: 'sky' }) {
  return <span className={`rounded-lg px-2 py-1 text-xs tabular-nums ${tone === 'sky' ? 'bg-slate-500/10 text-slate-900' : 'bg-slate-500/10 text-slate-800'}`}>{children}</span>;
}
function Fact({ k, children, wide = false }: { k: string; children: React.ReactNode; /** the whole row (the start time and its Admin edit) */ wide?: boolean }) {
  return <div className={`min-w-0 ${wide ? 'col-span-2' : ''}`}><dt className="text-xs text-slate-600">{k}</dt><dd className="font-semibold leading-snug">{children}</dd></div>;
}
function Line({ k, children }: { k: string; children: React.ReactNode }) {
  return <div className="grid grid-cols-[8.5rem_1fr] gap-2 px-3 py-2.5"><dt className="text-slate-600">{k}</dt><dd className="font-medium text-slate-900">{children}</dd></div>;
}
/** Run Feed (owner 27-12-2026): operators and Shift Incharges see any run of the machine as the owner does, read only. No money is on it */
export function RunFeedScreen({ m }: { m: Machine }) {
  const { person, boot } = useSession();
  if (!mayRunFeed(person?.role, isOwner(person, boot))) return <Card><p className="text-sm text-slate-700">For CVD operators, Shift Incharges and Admins.</p></Card>;
  return <OwnerMachine key={m.id} m={m} go={() => undefined} onFloor={() => undefined} look />;
}
/** the machine page's first screen: the owner and admin desks get the run view, the floor gets the next job (owner 14-12-2026) */
export function MachineHome({ m, floor, go, onPast }: { m: Machine; floor: Floor; go: (v: View) => void; onPast?: (b: PastBatch) => void }) {
  const { person, boot } = useSession(); const [floorScreen, setFloorScreen] = useState(false); const [hist, setHist] = useState<string | null>(null);
  const [past, setPast] = useState(false); const tell = useCallback((b: PastBatch) => { setPast(!!b); onPast?.(b); }, [onPast]);
  // Phase 6 (owner 20-12-2026): one run story for owner, admin, shift incharge and operator; the floor gets it while a run is on the machine
  const owner = person?.role === 'admin' || isOwner(person, boot) || m.state === 'operational';   // by role (21-12-2026), not the device's desk
  // a past run opened from "Last 10 runs" on a machine in Prep needed / Idle / Maintenance (owner 20-12-2026)
  if (hist) return <div className="space-y-3"><button type="button" onClick={() => setHist(null)} className="press min-h-11 text-sm font-semibold text-slate-900 underline">← Back to {m.code} now</button>
    <OwnerMachine key={hist} m={m} go={go} onFloor={() => setHist(null)} initialPick={hist} onPast={onPast} /></div>;
  return owner && !floorScreen ? <div className="space-y-4">{!past && <PrepCard m={m} floor={floor} go={go} />}<OwnerMachine m={m} go={go} onFloor={() => setFloorScreen(true)} onPast={tell} /></div>
    : <div className="space-y-4"><Overview m={m} floor={floor} go={go} /><PastRuns m={m} open={setHist} /></div>;
}

/** Last 10 runs + Result sheet for Admin / Shift Incharge / Lab operator on the floor view of a machine (owner 20-12-2026) */
function PastRuns({ m, open }: { m: Machine; open: (id: string) => void }) {
  const [runs, setRuns] = useState<any[] | null>(null); const [sel, setSel] = useState('');
  useEffect(() => {
    let stop = false;
    void supabase().from('cycles').select('id, batch_id, cycle_no, run_no, kodllin_job_no, status, start_at, end_at, avg_growth_rate').eq('machine_id', m.id).is('deleted_at', null)
      .order('start_at', { ascending: false, nullsFirst: false }).limit(11).then(async ({ data }) => {
        const list = data ?? []; const ids = [...new Set(list.map((c) => c.batch_id).filter(Boolean))] as string[];
        const { data: bs } = ids.length ? await supabase().from('batches').select('id, batch_no').in('id', ids) : { data: [] as any[] };
        const no = Object.fromEntries((bs ?? []).map((b: any) => [b.id, b.batch_no]));
        if (!stop) { setRuns(list.map((c) => ({ ...c, batch_no: no[c.batch_id] ?? null }))); setSel(list[0]?.id ?? ''); } });
    return () => { stop = true; };
  }, [m.id]);
  if (!runs?.length) return null;
  const c = runs.find((x) => x.id === sel) ?? runs[0];
  return <Section title="Run history">
    <div className="surface space-y-2 p-3">
      <label className="flex items-center gap-2 text-sm text-slate-600">Last 10 runs
        <select value={c.id} onChange={(e) => setSel(e.target.value)} aria-label="Last 10 runs" className="h-11 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900">
          {runs.slice(0, 10).map((x) => <option key={x.id} value={x.id}>{(x.run_no && batchName(m.code, x.run_no)) || x.kodllin_job_no || day(x.start_at)} · C{x.cycle_no}{x.status === 'running' ? ' · running' : ''}</option>)}</select></label>
      <p className="text-xs text-slate-600">{when(c.start_at)} → {c.end_at ? when(c.end_at) : 'not ended'}{num(c.avg_growth_rate) !== null ? ` · ${Number(c.avg_growth_rate).toFixed(1)} µm/h` : ''}</p>
      <div className="flex gap-2">
        <button type="button" onClick={() => open(c.id)} className="press min-h-11 flex-1 rounded-xl btn-liquid px-3 text-sm font-semibold">Open run</button>
        {c.batch_no && <Link href={`/result?q=${encodeURIComponent(c.batch_no)}`} className="press inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-white px-3 text-sm font-semibold text-slate-900 ring-1 ring-slate-900/10">Result sheet →</Link>}
      </div>
    </div>
  </Section>;
}
