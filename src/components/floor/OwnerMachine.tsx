'use client';
/* eslint-disable @typescript-eslint/no-explicit-any -- rows straight from the database */
// Owner / admin machine page. Owner 15-12-2026: "the owner cannot easily understand what run is running, the details of the current run,
// the facts, the observations of the operator or supervisor, the photos, the parameters and their changes … well organised, not
// cluttered". So: one run card on top (what is running, how far, is it healthy, the floor's plan), then four tabs that each answer
// one question: This run (the facts and the latest from the floor) · Parameters (now, and every change) · Floor notes (what the
// operators and supervisors wrote, by day, with their photos) · Photos (by day and by moment, with the time and who took them).
// The data is loaded by useRunData; OwnerRun only draws, so it can be previewed. Read only, through the same rules as Running data.
import { ResultState } from '@/components/EditResult';
import type { EditCell } from '@/lib/resultEdit';
import Link from 'next/link';
import { useEffect, useMemo, useReducer, useState } from 'react';
import ActIcon from '@/components/ActIcon';
import PhotoView from '@/components/PhotoView';
import { BatchName, Button, Card, List, Row, Section } from '@/components/ui';
import { batchTag } from '@/lib/batchName';
import { gainCt } from '@/lib/command';
import { depositionHours, hhmm, type Floor, type Machine, machineStatusLabel } from '@/lib/floor';
import { photoLinks } from '@/lib/photos';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/lib/session';
import { staffOf } from '@/lib/staff';
import { Spark } from './RunningData';
import ParamChart from './ParamChart';
import { fmtN, ISSUES, logging, machineEvents, num, planText, reportAsReading, paramRows, pieceHealth, projection, type Reading, remarkIssues, rpPct, verdict } from '@/lib/runInsight';
import Overview, { StartTime, type View } from './Overview';
import { isOwner } from '@/lib/desk';

const TZ = 'Asia/Kolkata';
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: TZ, day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
const clock = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
const day = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: TZ, day: '2-digit', month: 'short' }) : '—');
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: TZ });
const dayName = (iso: string, now: number) => { const k = dayKey(iso);
  return k === dayKey(new Date(now).toISOString()) ? 'Today' : k === dayKey(new Date(now - 864e5).toISOString()) ? 'Yesterday' : new Date(iso).toLocaleDateString('en-IN', { timeZone: TZ, weekday: 'short', day: '2-digit', month: 'short' }); };
const ago = (iso: string | null | undefined, now: number) => { if (!iso) return '—'; const h = (now - new Date(iso).getTime()) / 3_600_000;
  return h < 1 ? `${Math.max(1, Math.round(h * 60))} min ago` : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`; };
const avg = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x !== null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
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

export type Photo = { id: string; entity_id: string; entity_type: string; storage_path: string; kind: string; taken_at: string; created_by?: string | null };
export type RunData = { cyc: any | null; runs: any[]; reasons: Record<string, string>; rd: Reading[]; reps: Reading[]; hist: Reading[]; who: Record<string, string>;
  ph: Photo[]; urls: Record<string, string>; full: Record<string, string>; batch: any | null; recipe: string | null; leaks: any[]; heat: any[];
  cells: { n: number; inMachine: number; startH: number | null } | null; now: number;
  /** Run Feed (0134 cycle_feed): SOP stages + signer, leak tests with laps, methane segments, admin overrides; and the cleaning checklist before the run */
  feed?: { stages: any[]; leaks: any[]; segments: any[]; overrides: any[] } | null; clean?: { at: string; by: string | null; steps: number } | null };

type Core = Omit<RunData, 'cyc' | 'runs' | 'reasons'>;
type Raw = Awaited<ReturnType<typeof fetchCore>>;
// stale-while-revalidate (21-12-2026): the last runs list per machine and the last run data per cycle id stay in memory for the app's life, so
// reopening a machine draws at once and then refreshes; capped so a long shift of browsing machines does not grow without end
const RUNS = new Map<string, { runs: any[]; reasons: Record<string, string> }>(); const CORE = new Map<string, Core>();
const keep = <V,>(map: Map<string, V>, k: string, v: V) => { map.delete(k); map.set(k, v); if (map.size > 24) map.delete(map.keys().next().value as string); };
const PH = 'id, entity_id, entity_type, storage_path, kind, taken_at, created_by';
type Sb = ReturnType<typeof supabase>;
/** every per-run read that needs only the cycle id, its batch and its start: one round of parallel reads, then one more for the rows that hang off them */
async function fetchCore(sb: Sb, machineId: string, c: { id: string; batch_id: string | null; start_at: string | null }) {
  const [{ data: r }, { data: dr }, { data: b }, { data: cp }, { data: mp }, { data: ch }, { data: bc }, { data: lk }, { data: ht }, { data: fd }, { data: cl }] = await Promise.all([
    sb.from('readings').select('*').eq('cycle_id', c.id).is('deleted_at', null).order('taken_at'),
    sb.from('defect_reports').select('id, at, defects, cells, defect_cells, events, note, plan, plan_hours, person_id').eq('cycle_id', c.id).is('deleted_at', null).order('at'),
    c.batch_id ? sb.from('batches').select('batch_no, ident_run, total_pieces, total_weight, no_of_moly, moly_stacking_text, seed_size, seed_make, holder_size, deposition_area_pct, recipe_id, loaded_at').eq('id', c.batch_id).maybeSingle() : Promise.resolve({ data: null as any }),
    sb.from('photos').select(PH).eq('entity_type', 'cycle').eq('entity_id', c.id).is('deleted_at', null),
    sb.from('photos').select(PH).eq('entity_type', 'machine').eq('entity_id', machineId).is('deleted_at', null).order('taken_at', { ascending: false }).limit(8),
    sb.from('cycle_cell_heights').select('start_height').eq('cycle_id', c.id),
    c.batch_id ? sb.from('batch_cells').select('start_height, released_at').eq('batch_id', c.batch_id).is('deleted_at', null) : Promise.resolve({ data: [] as any[] }),
    sb.rpc('leak_history', { p_machine: machineId, p_limit: 80 }), sb.rpc('heat_status', { p_cycle: c.id }),
    // Run Feed extras (owner 20-12-2026): SOP steps / segments / overrides (0134; absent before it is applied) and the last cleaning checklist before the start
    sb.rpc('cycle_feed', { p_cycle: c.id }),
    c.start_at ? sb.from('checklist_runs').select('id, completed_at, operator_name').eq('machine_id', machineId).is('deleted_at', null).not('completed_at', 'is', null)
      .lte('completed_at', c.start_at).gte('completed_at', new Date(Date.parse(c.start_at) - 7 * 864e5).toISOString()).order('completed_at', { ascending: false }).limit(1) : Promise.resolve({ data: [] as any[] })]);
  const feed = (fd as RunData['feed']) ?? null; const clRun = (cl ?? [])[0] as any;
  const readings = (r ?? []) as Reading[]; const ids = readings.map((x) => x.id);
  const reports = (dr ?? []).map((x: any) => ({ ...reportAsReading(x), cells: x.cells, defect_cells: x.defect_cells, defects: x.defects, note: x.note })) as Reading[];
  const [{ data: cs }, { data: sp }, { data: rp }, { data: rc }] = await Promise.all([
    clRun ? sb.from('checklist_run_steps').select('done_by_name').eq('run_id', clRun.id).is('deleted_at', null) : Promise.resolve({ data: [] as any[] }),
    feed?.stages.length ? sb.from('photos').select(PH).eq('entity_type', 'cycle_stage').in('entity_id', feed.stages.map((x: any) => x.id)).is('deleted_at', null) : Promise.resolve({ data: [] as any[] }),
    ids.length || reports.length ? sb.from('photos').select(PH).in('entity_type', ['reading', 'defect_report']).in('entity_id', [...ids.slice(-80), ...reports.map((x) => x.id)]).is('deleted_at', null) : Promise.resolve({ data: [] as any[] }),
    b?.recipe_id ? sb.from('recipes').select('name').eq('id', b.recipe_id).maybeSingle() : Promise.resolve({ data: null as any })]);
  return { key: c, readings, reports, b, ph: [...(cp ?? []), ...(rp ?? []), ...(mp ?? []), ...(sp ?? [])] as Photo[], ch: ch ?? [], bc: bc ?? [], lk: (lk ?? []) as any[], ht, feed, clRun, clSteps: cs ?? [], recipe: (rc as any)?.name ?? null };
}
const sameStart = (a: string | null | undefined, b: string | null | undefined) => (a ? Date.parse(a) : 0) === (b ? Date.parse(b) : 0);

/** everything the run story shows about the machine's current (else last, else the picked) run. Owner 21-12-2026 ("Loading PE01's run…" stall):
 *  the running cycle in the floor snapshot is fetched at once, side by side with the runs list; names come from the people already on the phone;
 *  the 3,000-row baseline of past readings follows in the background; the last result is kept per cycle id and shown while it refreshes. */
export function useRunData(m: Machine, pick?: string | null, people?: { id: string; name: string }[]): RunData | null | undefined {
  const [, bump] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    let stop = false; const sb = supabase(); const tick = () => { if (!stop) bump(); };
    const g = !pick && m.cycle ? { id: m.cycle.id, batch_id: m.batch?.id ?? null, start_at: m.cycle.start_at } : null;
    const early = g ? fetchCore(sb, m.id, g) : null; early?.catch(() => undefined);
    void (async () => {
      const { data } = await sb.from('cycles').select('id, batch_id, cycle_no, run_no, kodllin_job_no, status, start_at, end_at, run_hours, avg_growth_rate, net_height, end_reason_id, avg_batch_height, started_by_name, weight_entering, output_weight, shutdown_at, shutdown_reason_id, shutdown_note, shutdown_by')
        .eq('machine_id', m.id).is('deleted_at', null).order('start_at', { ascending: false, nullsFirst: false }).limit(21);
      if (stop || !data) return;
      const list = data; keep(RUNS, m.id, { runs: list, reasons: RUNS.get(m.id)?.reasons ?? {} }); tick();
      const rids = [...new Set(list.flatMap((c) => [c.end_reason_id, c.shutdown_reason_id]).filter(Boolean))] as string[];
      if (rids.length) void sb.from('closure_reasons').select('id, name').in('id', rids).then(({ data: cr }) => {
        keep(RUNS, m.id, { runs: list, reasons: Object.fromEntries((cr ?? []).map((x: any) => [x.id, x.name])) }); tick(); });
      const cyc = pickRun(list, pick); if (!cyc) return;
      const raw: Raw = await (early && g!.id === cyc.id && g!.batch_id === cyc.batch_id && sameStart(g!.start_at, cyc.start_at) ? early : fetchCore(sb, m.id, cyc));
      if (stop) return;
      const known = Object.fromEntries((people ?? []).map((p) => [p.id, p.name]));
      const ids = [...new Set([...raw.readings, ...raw.reports].map((x) => x.created_by).concat(raw.ph.map((p) => p.created_by), [cyc.shutdown_by]).filter(Boolean))] as string[];
      const missing = ids.filter((id) => !known[id]);
      const { data: pp } = missing.length ? await sb.from('people').select('id, name').in('id', missing) : { data: [] as any[] };
      if (stop) return;
      // Pre-/Post-Leak of this run (pre tests are saved before the cycle exists) and its PE15 heat rounds
      const runNo = cyc.run_no ?? cyc.kodllin_job_no; const t0 = cyc.start_at ? Date.parse(cyc.start_at) : 0;
      const leaks = raw.lk.filter((x) => (x.cycle_no === cyc.cycle_no && x.run_no === runNo) || (!x.cycle_no && x.phase === 'pre' && t0 && Date.parse(x.at) <= t0 && t0 - Date.parse(x.at) < 48 * 3_600_000));
      const clBy = [...new Set(raw.clSteps.map((x: any) => x.done_by_name).filter(Boolean))].join(', ') || raw.clRun?.operator_name || null;
      const prev = CORE.get(cyc.id);
      keep(CORE, cyc.id, { feed: raw.feed, clean: raw.clRun ? { at: raw.clRun.completed_at, by: clBy, steps: raw.clSteps.length } : null, rd: raw.readings, reps: raw.reports,
        hist: prev?.hist ?? [], batch: raw.b ?? null, recipe: raw.recipe, ph: raw.ph, leaks, heat: (raw.ht as any)?.rounds ?? [],
        who: { ...known, ...Object.fromEntries((pp ?? []).map((p: any) => [p.id, p.name])) },
        cells: { n: raw.bc.length, inMachine: raw.bc.filter((x: any) => !x.released_at).length, startH: avg(raw.ch.map((x: any) => num(x.start_height))) ?? avg(raw.bc.map((x: any) => num(x.start_height))) },
        urls: prev?.urls ?? {}, full: prev?.full ?? {}, now: Date.now() });
      tick();
      const patch = (p: Partial<Core>) => { const c = CORE.get(cyc.id); if (c) { keep(CORE, cyc.id, { ...c, ...p }); tick(); } };
      // the machine's usual band per parameter (last 10 runs): in the background, it only adds "usual …" and the out-of-band flag
      const past = list.filter((c) => c.id !== cyc.id && c.status !== 'running').slice(0, 10).map((c) => c.id);
      if (past.length) void sb.from('readings').select('id, taken_at, temp, moly_temp, power, ref_power, chamber, plenum, m_torr, h2, ch4, n2, o2, ar').in('cycle_id', past).is('deleted_at', null).limit(3000)
        .then(({ data: hr }) => { if (!stop && hr) patch({ hist: hr as Reading[] }); });
      const paths = [...new Set(raw.ph.map((p) => p.storage_path))];
      // previews only (owner 22-12-2026, iPhone half-drawn thumbnails): the full original is asked for when a photo is opened (PhotoView `path`)
      if (paths.length) void photoLinks(paths).then((urls) => { if (!stop) patch({ urls }); });
    })().catch(() => undefined);
    return () => { stop = true; };
  }, [m.id, pick]); // eslint-disable-line react-hooks/exhaustive-deps -- the snapshot's cycle and the people list seed the first read only

  const R = RUNS.get(m.id); if (!R) return undefined;
  const cyc = pickRun(R.runs, pick); if (!cyc) return null;
  const C = CORE.get(cyc.id);
  return C ? { cyc, runs: R.runs, reasons: R.reasons, ...C } : undefined;
}
const pickRun = (list: any[], pick?: string | null) => (pick && list.find((c) => c.id === pick)) || list.find((c) => c.status === 'running') || list[0] || null;

type Act = { label: string; sub?: string; view: View; ic?: string };
type Tab = 'story' | 'params' | 'photos';
type EType = 'reading' | 'defect' | 'start' | 'shutdown' | 'recipe' | 'leak' | 'heat' | 'stage' | 'stop' | 'resume' | 'result' | 'clean' | 'edit';
type Entry = { id: string; at: string; type: EType; tag?: string; by: string | null; lines: { t: string; tone?: 'red' | 'amber' | 'sky' | 'quote' }[];
  changes: { k: string; from: number; to: number }[]; photos: Photo[]; quiet: boolean;
  /** Pass / Fail / Back-dated by Admin … next to the type (owner 20-12-2026: Run Feed cards) */ badges?: { t: string; tone: 'green' | 'red' | 'violet' | 'amber' }[]; photoLabel?: string };
// the SOP step names (0130) as the Run Feed shows them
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

export default function OwnerMachine({ m, go, onFloor, initialPick = null }: { m: Machine; go: (v: View) => void; onFloor: () => void; initialPick?: string | null }) {
  const { can, person, boot } = useSession(); const [pick, setPick] = useState<string | null>(initialPick); const d = useRunData(m, pick, staffOf(boot));
  const owner = isOwner(person, boot);   // owner 15-12-2026: the owner watches; readings, defects, shut down and photos are floor work
  // the floor steps an admin may also do here; everything else is on the floor screen
  const shut = m.state === 'operational' && !!m.cycle?.shutdown_at;
  const actions: Act[] = [];
  if (!owner && shut && can('floor.end_cycle')) actions.push({ label: 'Resume or make the result', sub: 'Resume same cycle (no result) · or Result & close cycle', view: 'end', ic: 'result' });
  if (!owner && m.state === 'operational' && !shut && can('floor.reading')) actions.push({ label: 'Add reading', sub: 'Values pre-filled · photos inside', view: 'reading', ic: 'reading' });
  if (!owner && m.state === 'operational' && !shut && can('floor.reading')) actions.push({ label: 'Report a defect', sub: 'Dots, cloud, crack, over heat', view: 'defect', ic: 'defect' });
  if (!owner && m.state === 'operational' && !shut && can('floor.end_cycle')) actions.push({ label: 'Shut down', sub: 'Time, reason and photo', view: 'end', ic: 'end' });
  if (!owner && can('floor.photos')) actions.push({ label: 'Machine photos', sub: 'Take a photo of the machine', view: 'photos', ic: 'photos' });
  // owner 21-12-2026: no more "Loading PE01's run…" — the work, the quick links and the run header come from the floor snapshot at once; only the feed waits
  if (d === undefined) return <RunShell m={m} actions={pick ? [] : actions} go={go} onFloor={onFloor} />;
  if (d === null) return <div className="space-y-4"><QuickLinks m={m} batchNo={m.batch?.batch_no ?? null} /><Card><p className="font-semibold">{m.code} · {machineStatusLabel(m)}</p><p className="text-sm text-slate-600">No run on this machine yet.</p></Card>
    <Work m={m} actions={actions} go={go} onFloor={onFloor} /></div>;
  const current = !pick || d.cyc.id === m.cycle?.id || pick === d.runs[0]?.id;
  return <OwnerRun m={m} d={d} actions={current ? actions : []} go={go} onFloor={onFloor} startTime={m.cycle && current ? <StartTime m={m} /> : null} pick={setPick} />;
}

/** the owner page itself, drawn from RunData (no loading here) */
export function OwnerRun({ m, d, actions, go, onFloor, startTime, pick }: { m: Machine; d: RunData; actions: Act[]; go: (v: View) => void; onFloor: () => void; startTime?: React.ReactNode; pick?: (id: string) => void }) {
  const { cyc: cyc0, runs, reasons, rd, reps, hist, who, ph, urls, full, batch, recipe, cells, now, leaks = [], heat = [], feed = null, clean = null } = d;
  // PE10 (21-12-2026): an Admin edit of the start time reaches the live floor copy (m.cycle) first; the run loaded on open kept the old
  // start, so the header, the progress bar and the Run Feed disagreed with Deposition. The running cycle reads start / shut down /
  // segments from the live copy, and every hour on this page comes from one depositionHours() call.
  const live = cyc0?.status === 'running' && m.cycle?.id === cyc0.id ? m.cycle : null;
  const cyc = useMemo(() => (live ? { ...cyc0, start_at: live.start_at ?? cyc0.start_at, shutdown_at: live.shutdown_at ?? cyc0.shutdown_at } : cyc0), [cyc0, live]);
  const liveSegs = live?.segments?.length ? live.segments : null;
  const [chart, setChart] = useState<(typeof FLOOR_PARAMS)[number] | null>(null);
  const [tab, setTab] = useState<Tab>('story');
  const running = cyc.status === 'running'; const shutAt: string | null = cyc.shutdown_at ?? m.cycle?.shutdown_at ?? null;
  const run = batchTag(m.batch, m.code)?.run ?? batch?.ident_run ?? cyc.run_no ?? cyc.kodllin_job_no ?? null;
  // the machine's runs before this one: the last-10 baseline (owner 20-12-2026: µm/h vs the reactor's last 10 runs)
  const done = useMemo(() => runs.filter((c) => c.id !== cyc.id && c.status !== 'running' && (!cyc.start_at || !c.start_at || c.start_at < cyc.start_at)).slice(0, 10), [runs, cyc]);
  const base = avg(done.map((c) => num(c.avg_growth_rate)));
  const name = (id?: unknown) => (typeof id === 'string' && who[id]) || null;
  const byOf = (r: Reading) => name(r.created_by) ?? (r.kodllin_id ? 'Kodllin' : null);
  const phOf = (id: string) => ph.filter((p) => (p.entity_type === 'reading' || p.entity_type === 'defect_report') && p.entity_id === id);
  const runPh = ph.filter((p) => p.entity_type === 'cycle'); const machPh = ph.filter((p) => p.entity_type === 'machine');

  const a = useMemo(() => {
    const endMs = running ? (shutAt ? new Date(shutAt).getTime() : now) : cyc.end_at ? new Date(cyc.end_at).getTime() : now;
    const hours = live ? depositionHours(live, now) : cyc.start_at ? (endMs - new Date(cyc.start_at).getTime()) / 3_600_000 : num(cyc.run_hours);
    const vals = rd.filter(hasValues);
    const rows = paramRows(vals, hist); const both = [...rd, ...reps].sort((x, y) => x.taken_at.localeCompare(y.taken_at));
    const health = pieceHealth(both); const log = logging(vals, cyc.start_at, endMs);
    const last = vals.at(-1) ?? null; const lastGapH = last ? (now - new Date(last.taken_at).getTime()) / 3_600_000 : null;
    const pr = projection({ hours, startIso: cyc.start_at, startHeight: cells?.startH ?? num(cyc.avg_batch_height),
      pastHours: done.map((c) => num(c.run_hours)).filter((x): x is number => x !== null && x > 0),
      pastRates: done.map((c) => num(c.avg_growth_rate)).filter((x): x is number => x !== null && x > 0) });
    const events = machineEvents(both);
    const planned = [...both].reverse().find((x) => x.plan) ?? null;
    return { hours, rows, health, log, last, pr, events, planned, vals, v: verdict({ running: running && !shutAt, lastGapH, rows, health, rp: rpPct(last), events }) };
  }, [rd, reps, hist, cyc, cells, done, running, shutAt, now, live]);

  // one timeline of everything that happened in the run, oldest first: start, readings (with what changed), defect reports, recipe changes, shut down
  const entries = useMemo(() => {
    const out: Entry[] = [];
    if (cyc.start_at) out.push({ id: 'start', at: cyc.start_at, type: 'start', by: cyc.started_by_name ?? null, changes: [], photos: runPh.filter((p) => p.kind === 'plotting'), quiet: false,
      lines: [{ t: `Methane start · cycle ${cyc.cycle_no}${recipe ? ` · recipe ${recipe}` : ''}` }, { t: `Started ${when(cyc.start_at)}${cyc.started_by_name ? ` by ${cyc.started_by_name}` : ''}` }] });
    let prev: Reading | null = null;
    for (const r of [...rd, ...reps].sort((x, y) => x.taken_at.localeCompare(y.taken_at))) {
      const lines: Entry['lines'] = []; const isRep = !!r.report;
      if (isRep) {
        const dc = (r.defect_cells ?? {}) as Record<string, number[]>; const df = (r.defects ?? {}) as Record<string, number>;
        for (const i of ISSUES) if (Number(df[i.key] ?? 0) > 0) lines.push({ t: `${i.label}: ${df[i.key]} pc${df[i.key] === 1 ? '' : 's'}${dc[i.key]?.length ? ` (pieces ${dc[i.key].join(', ')})` : ''}`, tone: i.serious ? 'red' : 'amber' });
        if (r.note) lines.push({ t: String(r.note), tone: 'quote' });
      } else {
        if (r.observation) lines.push({ t: String(r.observation), tone: 'quote' });
        if (r.remark) { const bad = remarkIssues(r.remark).some((x) => ISSUES.find((i) => i.key === x.key)?.serious); lines.push({ t: String(r.remark), tone: bad ? 'red' : remarkIssues(r.remark).length ? 'amber' : undefined }); }
      }
      if (r.plan) lines.push({ t: `Plan: ${planText(r.plan as string, r.plan_hours, r.taken_at)}`, tone: 'sky' });
      const changes = !isRep && hasValues(r) && prev ? SETTING_KEYS.filter((k) => num(r[k]) !== null && num(prev![k]) !== null && num(r[k]) !== num(prev![k])).map((k) => ({ k, from: num(prev![k])!, to: num(r[k])! })) : [];
      if (!isRep && hasValues(r)) prev = r;
      const photos = phOf(r.id);
      out.push({ id: r.id, at: r.taken_at, type: isRep ? 'defect' : 'reading', by: byOf(r), lines, changes, photos, quiet: !isRep && !lines.length && !changes.length });
    }
    for (const c of m.batch?.recipe_changes ?? []) if (c.at >= (cyc.start_at ?? '')) out.push({ id: `rc${c.at}`, at: c.at, type: 'recipe', by: c.by, changes: [], photos: [], quiet: false,
      lines: [{ t: `Recipe ${c.from ?? '—'} → ${c.to ?? '—'}`, tone: 'sky' }, ...(c.note ? [{ t: c.note, tone: 'quote' as const }] : [])] });
    // vacuum / leak tests (owner 20-12-2026): Pass / Fail, the 3 laps of +0.0010 Torr, leak rate; feed rows (0134) first, else leak_history
    const lt = feed?.leaks?.length ? feed.leaks : leaks;
    for (const t of lt) { const laps = ((t.laps ?? []) as unknown[]).map(Number).filter((x) => x > 0); const tot = num(t.total_s) ?? (laps.length ? laps.reduce((a, b) => a + b, 0) : null);
      const pass = t.result === 'pass';
      out.push({ id: `lk${t.id}`, at: t.at, type: 'leak', tag: t.phase === 'pre' ? 'Pre-Leak' : 'Post-Leak', by: t.by ?? null, changes: [], photos: [], quiet: false,
        badges: [{ t: pass ? 'Pass' : 'Fail', tone: pass ? 'green' : 'red' }],
        // a Timed Δ test (0137) has no laps but an end pressure and its seconds: Δ Torr over the minutes
        lines: [{ t: `${t.phase === 'pre' ? 'Pre' : 'Post'}-leak ${!laps.length && t.end_torr != null && tot ? 'timed Δ' : '3-lap'} test${t.start_torr != null ? ` · start ${Number(t.start_torr).toFixed(4)} Torr` : ''}${!laps.length && t.end_torr != null ? ` → ${Number(t.end_torr).toFixed(4)} Torr` : ''}`, tone: pass ? undefined : 'red' },
          ...(laps.length ? [{ t: `Laps (+0.0010 Torr each): ${laps.map(secs).join(' · ')}${tot ? ` · total ${secs(tot)}` : ''}` }] : []),
          ...(!laps.length && t.end_torr != null && t.start_torr != null && tot ? [{ t: `Δ +${(Number(t.end_torr) - Number(t.start_torr)).toFixed(4)} Torr in ${Math.round(tot / 6) / 10} min · ${((Number(t.end_torr) - Number(t.start_torr)) / (tot / 60)).toFixed(4)} Torr/min · ${pass ? 'holds vacuum' : 'vacuum does not hold'}`, tone: pass ? undefined : 'red' as const }] : []),
          ...(tot && laps.length ? [{ t: `Leak rate ≈ ${((0.001 * laps.length) / (tot / 60)).toFixed(4)} Torr/min · ${pass ? 'holds vacuum' : 'vacuum does not hold'}`, tone: pass ? undefined : 'red' as const }] : []),
          ...(t.note ? [{ t: String(t.note), tone: 'quote' as const }] : [])] }); }
    // an Admin corrected the result or answered a Final request (0149): who, why
    for (const o of feed?.overrides ?? []) if (o.kind === 'result_edit' || o.kind === 'final_approval') out.push({ id: `ov${o.id}`, at: o.at, type: 'edit', tag: o.kind === 'final_approval' ? 'Final approval' : undefined, by: o.by ?? null, changes: [], photos: [], quiet: false,
      lines: [{ t: o.kind === 'result_edit' ? `Edited by Admin · ${o.reason}` : o.field === 'approve' ? 'Final approved by Admin' : 'Kept for the next cycle by Admin' }, ...(o.kind === 'result_edit' && o.field ? [{ t: `Changed: ${o.field}` }] : [])] });
    // chamber prep, O₂, escalations, chamber open … (SOP steps, 0130) with the signer
    for (const g of feed?.stages ?? []) { const bad = g.result === 'fail'; const esc = /^(h2_run|oring|plasma_on|plasma_off|maintenance_transfer)$/.test(g.stage);
      const round = g.stage === 'o2_treatment' && g.data?.round ? ` · round ${g.data.round}${g.data.minutes ? ` (${g.data.minutes} min)` : ''}` : '';
      out.push({ id: `st${g.id}`, at: g.at, type: 'stage', tag: g.stage === 'chamber_open' ? 'Chamber open' : esc ? 'Escalation' : g.stage === 'o2_treatment' ? 'O₂' : 'Chamber prep', by: g.by ?? null, changes: [],
        photos: ph.filter((x) => x.entity_type === 'cycle_stage' && x.entity_id === g.id), photoLabel: g.stage === 'chamber_open' ? 'Chamber open — lot condition' : g.stage === 'condition_check' ? 'Condition check' : undefined, quiet: false,
        badges: g.stage === 'condition_check' ? [{ t: bad ? 'Fail' : 'Pass', tone: bad ? 'red' : 'green' }] : esc ? [{ t: 'Escalation', tone: 'amber' }] : undefined,
        lines: [{ t: `${STAGE[g.stage] ?? g.stage}${round} · signed${g.by ? ` by ${g.by}` : ''}`, tone: bad ? 'red' : esc ? 'amber' : undefined }, ...(g.note ? [{ t: String(g.note), tone: 'quote' as const }] : [])] }); }
    if (clean) out.push({ id: 'clean', at: clean.at, type: 'clean', by: clean.by, changes: [], photos: [], quiet: false, badges: [{ t: 'Done', tone: 'green' }],
      lines: [{ t: `Cleaning checklist complete · ${clean.steps} step${clean.steps === 1 ? '' : 's'} signed${clean.by ? ` by ${clean.by}` : ''}` }] });
    // accidental stops / resumes and a shut-down that was resumed as the same cycle (segments, 0130 / 0134): downtime is not counted
    const segs = liveSegs ?? feed?.segments ?? [];
    segs.forEach((g, i) => { if (g.end_reason !== 'stop' || !g.end_at) return; const nx = segs[i + 1];
      const wasShut = /^Shut down/.test(String(g.note ?? ''));
      out.push({ id: `sp${g.seq}`, at: g.end_at, type: 'stop', tag: wasShut ? 'Shut down → resumed' : 'Methane stop', by: g.by ?? null, changes: [], photos: [], quiet: false,
        lines: [{ t: wasShut ? 'Shut down early · same cycle resumed (no result made)' : 'Methane stopped (accidental stop)', tone: 'amber' }, ...(g.note ? [{ t: String(g.note), tone: 'quote' as const }] : []),
          { t: `Active methane so far ${hrs(segHours(segs.slice(0, i + 1), cyc.start_at, g.end_at, now))}` }] });
      if (nx) out.push({ id: `rs${nx.seq}`, at: nx.start_at, type: 'resume', by: nx.by ?? null, changes: [], photos: [], quiet: false,
        lines: [{ t: `Methane resumed · segment ${nx.seq}`, tone: 'sky' }, { t: `Downtime ${hrs((Date.parse(nx.start_at) - Date.parse(g.end_at)) / 3_600_000)} excluded from deposition hours` },
          ...(nx.resume_note ? [{ t: String(nx.resume_note), tone: 'quote' as const }] : [])] }); });
    for (const h of heat) out.push({ id: `ht${h.round}`, at: h.at, type: 'heat', tag: h.furnace ?? 'PE15', by: h.by ?? null, changes: [], photos: [], quiet: false,
      lines: [{ t: `Heat round ${h.round} · ${h.result === 'pass' ? 'stress removed' : 'stress remaining'}`, tone: h.result === 'pass' ? undefined : 'amber' }, ...(h.note ? [{ t: String(h.note), tone: 'quote' as const }] : [])] });
    // shut down (stage 1): reason, remark, the exact time (Back-dated by Admin when an admin set a past time), active methane hours, inside-chamber photos
    const back = (feed?.overrides ?? []).some((o) => o.field === 'shutdown_backdated' || o.kind === 'shutdown_at');
    if (shutAt) out.push({ id: 'shutdown', at: shutAt, type: 'shutdown', by: name(cyc.shutdown_by), changes: [], photos: runPh.filter((p) => p.kind === 'shutdown'), photoLabel: 'Shutdown — inside chamber', quiet: false,
      badges: back ? [{ t: 'Back-dated by Admin', tone: 'violet' }] : undefined,
      lines: [{ t: `Shut down · ${reasons[cyc.shutdown_reason_id] ?? m.cycle?.shutdown_reason_id ?? 'reason not loaded'}`, tone: 'amber' }, ...(cyc.shutdown_note ? [{ t: String(cyc.shutdown_note), tone: 'quote' as const }] : []),
        { t: `Stopped at ${new Date(shutAt).toLocaleString('en-IN', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })} · active methane ${hrs(segHours(liveSegs ?? feed?.segments, cyc.start_at, shutAt, now))}` }] });
    // cycle result (stage 2 done): the summary and the result photos
    if (!running && cyc.end_at) { const gw = num(cyc.output_weight), wi = num(cyc.weight_entering);
      out.push({ id: 'result', at: cyc.end_at, type: 'result', by: null, changes: [], photos: runPh.filter((p) => p.kind === 'result'), quiet: false,
        lines: [{ t: `Cycle result · ${reasons[cyc.end_reason_id] ?? 'ended'}`, tone: 'sky' },
          { t: [num(cyc.avg_growth_rate) !== null ? `${Number(cyc.avg_growth_rate).toFixed(1)} µm/h` : null, num(cyc.net_height) !== null ? `net ${Number(cyc.net_height).toFixed(2)} mm` : null,
            num(cyc.avg_batch_height) !== null ? `avg height ${Number(cyc.avg_batch_height).toFixed(2)} mm` : null].filter(Boolean).join(' · ') || 'Heights on the result sheet' },
          { t: [wi !== null ? `in ${wi.toFixed(2)} ct` : null, gw !== null ? `out ${gw.toFixed(2)} ct` : null, (cells?.n ?? batch?.total_pieces) ? `${cells?.n || batch?.total_pieces} pcs` : null,
            num(cyc.run_hours) !== null ? `${hhmm(Number(cyc.run_hours))} run` : null].filter(Boolean).join(' · ') || '—' }] }); }
    return out.sort((x, y) => x.at.localeCompare(y.at));
  }, [rd, reps, ph, who, cyc, recipe, shutAt, reasons, m.batch?.recipe_changes, leaks, heat, feed, clean, now, running, cells, batch]); // eslint-disable-line react-hooks/exhaustive-deps

  // the shared verdict calls a first, non-serious defect "normal"; on this page anything the floor reported is a reason to look
  const v = a.v.level === 'good' && a.health.length ? { level: 'watch' as const, reasons: a.health.map((h) => `${h.label}: ${h.last ?? '?'} pcs (last written ${ago(h.at, now)})`) } : a.v;
  const L = LEVEL[v.level];
  const notes = entries.filter((e) => !e.quiet); const quiet = entries.length - notes.length;
  const lastBy = a.last ? byOf(a.last) : null;
  const pieces = cells?.n ? cells.inMachine : batch?.total_pieces ?? m.batch?.total_pieces ?? null;
  const ctIn = num(cyc.weight_entering) ?? num(batch?.total_weight);
  const startH = cells?.startH ?? num(cyc.avg_batch_height);
  const status = !running ? `Ended ${when(cyc.end_at)}${reasons[cyc.end_reason_id] ? ` · ${reasons[cyc.end_reason_id]}` : ''}` : shutAt ? `Shut down ${when(shutAt)} · waiting for result` : 'Growing';
  const photoCount = ph.length;

  return (
    <div className="space-y-4">
      {/* quick buttons on top (owner 20-12-2026): the result sheet and the maintenance history without scrolling past the last-10 chart */}
      <QuickLinks m={m} batchNo={batch?.batch_no ?? m.batch?.batch_no ?? null} />
      {/* the pinned run card: what is running, how far it is, is it healthy, what the floor plans; an ended run shows its result */}
      <Card>
        <p className="flex flex-wrap items-center gap-2"><span className="flex min-w-0 text-xl"><BatchName machine={m.code} run={run ?? '—'} asTitle /></span>
          <span className="rounded-lg bg-slate-500/10 px-2.5 py-1 text-sm font-semibold leading-none text-slate-800">Cycle {cyc.cycle_no}</span>
          {pick && runs.length > 1 && <label className="ml-auto flex items-center gap-1 text-xs text-slate-600 print:hidden">Last 10 runs
            <select value={cyc.id} onChange={(e) => pick(e.target.value)} className="h-9 max-w-[8.5rem] rounded-lg border border-slate-300 bg-white px-1 text-sm text-slate-900">
              {runs.slice(0, 11).map((c) => <option key={c.id} value={c.id}>{c.run_no || c.kodllin_job_no || day(c.start_at)} · c{c.cycle_no}</option>)}</select></label>}</p>
        <p className={`mt-1 text-base font-semibold ${shutAt && running ? 'text-amber-800' : ''}`}>{status}{running && !shutAt && a.hours !== null ? <span className="font-normal text-slate-600"> · {hhmm(a.hours)}</span> : null}</p>
        {a.hours !== null && a.pr.typical && running && <div className="mt-2">
          <div className="h-2 rounded-full bg-slate-500/15"><div className={`h-2 rounded-full ${shutAt ? 'bg-amber-500' : 'bg-sky-600'}`} style={{ width: `${a.pr.pct ?? 0}%` }} /></div>
          <p className="mt-1 flex justify-between text-xs text-slate-600"><span>{hhmm(a.hours)} of about {hhmm(a.pr.typical)}</span>{!shutAt && a.pr.endAt && <span>usual end ~{day(a.pr.endAt)}</span>}</p></div>}
        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
          <Fact k="Started" wide={!!startTime}>{startTime ?? when(cyc.start_at)}</Fact>
          <Fact k="Recipe">{recipe ?? m.batch?.recipe ?? '—'}</Fact>
          <Fact k="Pieces">{pieces ?? '—'}{ctIn ? ` · ${ctIn.toFixed(2)} ct` : ''}</Fact>
          <Fact k="Last reading">{a.last ? `${ago(a.last.taken_at, now)}${lastBy ? ` · ${lastBy}` : ''}` : 'none yet'}</Fact>
          {running && m.cycle?.id === cyc.id && <Fact k="Deposition">{hhmm(a.hours ?? 0)} active</Fact>}
          {running && base !== null && <Fact k="Usual growth">{base.toFixed(1)} µm/h (last 10)</Fact>}
        </dl>
        {running && !shutAt && <div className={`mt-3 rounded-xl p-3 ${L.c}`} role="status">
          <p className="flex items-center gap-2 font-semibold"><span className={`h-2.5 w-2.5 rounded-full ${L.d}`} aria-hidden />{L.t}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">{v.reasons.slice(0, 3).map((x) => <li key={x}>{x}</li>)}</ul>
          {v.reasons.length > 3 && <p className="mt-1 text-xs">+{v.reasons.length - 3} more in Concerns below</p>}</div>}
        {!running && <ResultCard m={m} cyc={cyc} base={base} batchNo={batch?.batch_no ?? m.batch?.batch_no ?? null} photos={runPh.filter((p) => p.kind === 'result')} urls={urls} full={full} />}
        {running && a.planned && <p className="mt-2 rounded-xl bg-sky-500/10 p-3 text-sm text-sky-900"><b>Floor plan:</b> {planText(a.planned.plan as string, a.planned.plan_hours, a.planned.taken_at)}
          <span className="block text-xs">{when(a.planned.taken_at)}{byOf(a.planned) ? ` · ${byOf(a.planned)}` : ''}</span></p>}
      </Card>
      {/* owner 22-12-2026: all the floor work in one block right under the run card: the first action big, the rest as rows (owner: none) */}
      <Work m={m} actions={actions} go={go} onFloor={onFloor} />

      <div role="tablist" aria-label="Run page" className="sticky top-0 z-10 grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 p-1 shadow-sm ring-1 ring-slate-900/5 print:hidden">
        {([['story', 'Run Feed', notes.length], ['params', 'Parameters', a.vals.length], ['photos', 'Photos', photoCount]] as [Tab, string, number | null][]).map(([k, label, n]) =>
          <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`min-h-12 rounded-xl px-0.5 text-[12.5px] font-semibold leading-tight ${tab === k ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-900/10' : 'text-slate-600'}`}>
            {label}{n !== null && <span className="block text-[11px] font-normal tabular-nums">{n}</span>}</button>)}
      </div>

      {tab === 'story' && <div role="tabpanel" aria-label="Run Feed" className="space-y-5">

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

        {/* Run Feed (owner 20-12-2026): newest first → oldest last */}
        <Section title="Run Feed" action={<span className="text-xs text-slate-600">newest first</span>}><div className="space-y-3">
          <Notes entries={[...notes].reverse()} quiet={quiet} all={[...entries].reverse()} urls={urls} full={full} code={m.code} now={now} /></div></Section>

        <Section title="About this run">
          <dl className="surface divide-y divide-slate-500/10 text-sm">
            <Line k="Batch">{batch?.batch_no ?? m.batch?.batch_no ?? '—'}</Line>
            <Line k="Growth">{cyc.cycle_no > 1 ? `Regrowth no. ${cyc.cycle_no - 1} (cycle ${cyc.cycle_no})` : 'First growth (cycle 1)'}</Line>
            <Line k="Pieces in machine">{pieces ?? '—'}{cells?.n && cells.inMachine !== cells.n ? ` (${cells.n - cells.inMachine} taken out of ${cells.n})` : ''}</Line>
            <Line k="Carats in">{ctIn ? `${ctIn.toFixed(2)} ct${pieces ? ` · ${(ctIn / pieces).toFixed(3)} ct a piece` : ''}` : '—'}</Line>
            <Line k="Start height">{startH !== null ? `${startH.toFixed(2)} mm (average)` : '—'}</Line>
            <Line k="Seed">{batch?.seed_size ? `${batch.seed_size} mm${batch.seed_make ? ` · ${batch.seed_make}` : ''}` : '—'}</Line>
            <Line k="Recipe">{recipe ?? m.batch?.recipe ?? '—'}{(m.batch?.recipe_changes?.length ?? 0) > 0 ? ` · changed ${m.batch!.recipe_changes!.length}×` : ''}</Line>
            <Line k="Moly">{[batch?.no_of_moly, batch?.moly_stacking_text].filter(Boolean).join(' · ') || '—'}</Line>
            {(batch?.holder_size || batch?.deposition_area_pct) && <Line k="Holder">{[batch?.holder_size, batch?.deposition_area_pct ? `area ${batch.deposition_area_pct}%` : null].filter(Boolean).join(' · ')}</Line>}
            <Line k="Started">{when(cyc.start_at)}{cyc.started_by_name ? ` · ${cyc.started_by_name}` : ''}</Line>
          </dl>
        </Section>

        {a.pr.rate !== null && <Section title="Growth (estimate)">
          <dl className="surface grid grid-cols-3 gap-2 p-3">
            <Fig k="Grown so far" v={a.pr.grown !== null ? `${a.pr.grown.toFixed(2)} mm` : '—'} />
            <Fig k="Height now" v={a.pr.heightNow !== null ? `${a.pr.heightNow.toFixed(2)} mm` : '—'} />
            <Fig k="At usual end" v={a.pr.heightEnd !== null ? `${a.pr.heightEnd.toFixed(2)} mm` : '—'} /></dl>
          <p className="mt-1 px-1 text-xs text-slate-600">At {m.code}&apos;s usual {a.pr.rate.toFixed(1)} µm an hour. The real heights are measured at the result.</p>
        </Section>}

        {done.length > 0 && <Section title={`${m.code}'s last ${done.length} runs`}>
          <div className="surface p-3">
            <ul className="space-y-1.5">{done.map((c) => { const max = Math.max(1, ...done.map((x) => num(x.avg_growth_rate) ?? 0));
              return <li key={c.id} className="grid grid-cols-[5.5rem_1fr_2.75rem] items-center gap-2 text-xs">
                <span className="truncate">{c.run_no || c.kodllin_job_no || day(c.start_at)} · c{c.cycle_no}</span>
                <span className="min-w-0"><span className="block h-2.5 rounded-full bg-slate-500/15"><span className="block h-2.5 rounded-full bg-sky-600" style={{ width: `${((num(c.avg_growth_rate) ?? 0) / max) * 100}%` }} /></span>
                  <span className="block truncate text-slate-600">{num(c.run_hours) ? hhmm(num(c.run_hours)) : '—:—'} · {reasons[c.end_reason_id] ?? 'end reason not written'}</span></span>
                <span className="text-right tabular-nums">{num(c.avg_growth_rate) !== null ? Number(c.avg_growth_rate).toFixed(1) : '—'}</span></li>; })}</ul>
            <p className="mt-2 text-xs text-slate-600">Bar and number: growth in µm an hour, newest run first.</p>
          </div>
        </Section>}

      </div>}
      {chart && <ParamChart p={{ key: chart.key, label: chart.label, unit: chart.unit, set: 'set' in chart ? chart.set : undefined }} readings={a.vals} startAt={cyc.start_at} byOf={byOf} onClose={() => setChart(null)} />}

      {tab === 'params' && <div role="tabpanel" aria-label="Parameters" className="space-y-5">
        <Section title="Now, and since the start" action={a.last && <span className="text-xs text-slate-600">{when(a.last.taken_at)}</span>}>
          {a.vals.length ? <ul className="surface divide-y divide-slate-500/10">
            {FLOOR_PARAMS.map((p) => { const r = a.rows.find((x) => x.key === p.key); if (!r) return null;
              const set = 'set' in p ? num(a.last?.[p.set]) : null; const moved = r.start !== null && r.now !== null && r.now !== r.start;
              return <li key={p.key}><button type="button" onClick={() => setChart(p)} aria-label={`${p.label}: open the detailed chart`}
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
        <Photos entries={entries} machPh={machPh} who={who} urls={urls} full={full} code={m.code} now={now} />
      </div>}

      {!!m.pending && <p className="rounded-lg bg-sky-50 p-2 text-xs text-sky-900">{m.pending} entr{m.pending > 1 ? 'ies' : 'y'} on this phone not synced yet.</p>}
    </div>);
}

const TYPE = { reading: { t: 'Reading', c: 'bg-slate-500/10 text-slate-800' }, defect: { t: 'Defect report', c: 'bg-red-500/10 text-red-800' }, start: { t: 'Start', c: 'bg-emerald-500/10 text-emerald-800' },
  shutdown: { t: 'Shut down', c: 'bg-amber-400/15 text-amber-900' }, recipe: { t: 'Recipe', c: 'bg-sky-500/10 text-sky-900' },
  leak: { t: 'Leak test', c: 'bg-violet-500/10 text-violet-900' }, heat: { t: 'PE15', c: 'bg-amber-400/15 text-amber-900' },
  stage: { t: 'Chamber prep', c: 'bg-sky-500/10 text-sky-900' }, stop: { t: 'Methane stop', c: 'bg-amber-400/15 text-amber-900' }, resume: { t: 'Resume', c: 'bg-emerald-500/10 text-emerald-800' },
  result: { t: 'Cycle result', c: 'bg-sky-500/10 text-sky-900' }, clean: { t: 'Cleaning', c: 'bg-emerald-500/10 text-emerald-800' }, edit: { t: 'Admin edit', c: 'bg-violet-500/10 text-violet-900' } } as const;
const BADGE = { green: 'bg-emerald-500/10 text-emerald-800', red: 'bg-red-500/10 text-red-800', violet: 'bg-violet-500/10 text-violet-900', amber: 'bg-amber-400/15 text-amber-900' } as const;
const TONE = { red: 'font-semibold text-red-800', amber: 'text-amber-800', sky: 'font-semibold text-sky-800', quote: 'text-slate-900' } as const;

// a feed message (owner 20-12-2026): who + time, the text, parameter-change chips, a 3-photo strip
function EntryCard({ e, urls, full, code, now }: { e: Entry; urls: Record<string, string>; full: Record<string, string>; code: string; now: number }) {
  return <div className="surface mr-6 space-y-1.5 rounded-2xl rounded-tl-sm p-3">
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600"><span className={`rounded px-1.5 py-0.5 font-semibold ${TYPE[e.type].c}`}>{e.tag ?? TYPE[e.type].t}</span>
      {e.badges?.map((b) => <span key={b.t} className={`rounded px-1.5 py-0.5 font-semibold ${BADGE[b.tone]}`}>{b.t}</span>)}
      <span className="tabular-nums">{clock(e.at)}</span>{e.by && <span>· {e.by}</span>}<span className="ml-auto">{ago(e.at, now)}</span></p>
    {e.lines.map((l, i) => <p key={i} className={`text-[15px] leading-snug ${l.tone ? TONE[l.tone] : 'text-slate-800'}`}>{l.tone === 'quote' ? `“${l.t}”` : l.t}</p>)}
    {e.changes.length > 0 && <div className="flex flex-wrap gap-1.5">{e.changes.map((c) => <Chip key={c.k}>{keyLabel(c.k)} {fmtN(c.from)} → <b>{fmtN(c.to)}</b></Chip>)}</div>}
    {e.photos.length > 0 && e.photoLabel && <p className="pt-1 text-xs font-semibold text-slate-700">{e.photoLabel} · {e.photos.length}</p>}
    {e.photos.length > 0 && <div className="grid grid-cols-3 gap-1.5 pt-1">{e.photos.slice(0, e.photoLabel ? 6 : 3).map((p) => <PhotoView key={p.id} src={urls[p.storage_path]} full={full[p.storage_path]} path={p.storage_path} lazy alt={`${code} ${TYPE[e.type].t} ${when(p.taken_at)}`} className="block aspect-square w-full" />)}</div>}
  </div>;
}

/** the run's feed, oldest first like a chat; readings with nothing written are folded away */
function Notes({ entries, quiet, all, urls, full, code, now }: { entries: Entry[]; quiet: number; all: Entry[]; urls: Record<string, string>; full: Record<string, string>; code: string; now: number }) {
  const [showAll, setShowAll] = useState(false);
  const list = showAll ? all : entries;
  const days = list.reduce<{ k: string; at: string; e: Entry[] }[]>((o, e) => { const k = dayKey(e.at); const g = o.find((x) => x.k === k); if (g) g.e.push(e); else o.push({ k, at: e.at, e: [e] }); return o; }, []);
  return <>
    {!list.length && <p className="surface p-3 text-sm text-slate-700">Nothing written in this run yet.</p>}
    {days.map((g) => <section key={g.k} aria-label={dayName(g.at, now)} className="space-y-2">
      <h3 className="px-1 text-sm font-semibold text-slate-700">{dayName(g.at, now)}</h3>
      {g.e.map((e) => e.quiet ? <p key={e.id} className="px-1 text-xs text-slate-600">{clock(e.at)} · reading{e.by ? ` by ${e.by}` : ''}, nothing written, no change{e.photos.length ? ` · ${e.photos.length} photo${e.photos.length > 1 ? 's' : ''}` : ''}</p>
        : <EntryCard key={e.id} e={e} urls={urls} full={full} code={code} now={now} />)}
    </section>)}
    {quiet > 0 && <button type="button" onClick={() => setShowAll((x) => !x)} className="h-11 w-full rounded-xl text-sm font-semibold text-sky-700 ring-1 ring-inset ring-slate-300">
      {showAll ? 'Hide readings with nothing written' : `Show ${quiet} reading${quiet > 1 ? 's' : ''} with nothing written`}</button>}
  </>;
}

/** photos by day, then by moment (start, each reading, each defect report, shut down), with the time and who took them */
function Photos({ entries, machPh, who, urls, full, code, now }: { entries: Entry[]; machPh: Photo[]; who: Record<string, string>; urls: Record<string, string>; full: Record<string, string>; code: string; now: number }) {
  const withPh = [...entries].reverse().filter((e) => e.photos.length);
  const days = withPh.reduce<{ k: string; at: string; e: Entry[] }[]>((o, e) => { const k = dayKey(e.at); const g = o.find((x) => x.k === k); if (g) g.e.push(e); else o.push({ k, at: e.at, e: [e] }); return o; }, []);
  const grid = (ps: Photo[], label: string) => <div className="grid grid-cols-3 gap-2">{ps.map((p) => <PhotoView key={p.id} src={urls[p.storage_path]} full={full[p.storage_path]} path={p.storage_path} lazy alt={`${code} ${label} ${when(p.taken_at)}`} className="block aspect-square w-full" />)}</div>;
  if (!withPh.length && !machPh.length) return <p className="surface p-3 text-sm text-slate-700">No photos in this run yet.</p>;
  return <>
    {days.map((g) => <section key={g.k} aria-label={`Photos ${dayName(g.at, now)}`} className="space-y-2">
      <h3 className="px-1 text-sm font-semibold text-slate-700">{dayName(g.at, now)}</h3>
      {g.e.map((e) => { const by = e.by ?? (e.photos[0]?.created_by ? who[e.photos[0].created_by] : null);
        return <div key={e.id} className="surface space-y-2 p-3">
          <p className="flex flex-wrap items-center gap-x-2 text-xs text-slate-600"><span className={`rounded px-1.5 py-0.5 font-semibold ${TYPE[e.type].c}`}>{e.photoLabel ?? (e.type === 'start' ? 'Plotting' : e.type === 'result' ? 'Cycle result' : TYPE[e.type].t)}</span>
            <span className="tabular-nums">{clock(e.at)}</span>{by && <span>· {by}</span>}<span className="ml-auto">{e.photos.length} photo{e.photos.length > 1 ? 's' : ''}</span></p>
          {e.lines.find((l) => l.tone === 'quote') && <p className="text-sm text-slate-800">“{e.lines.find((l) => l.tone === 'quote')!.t}”</p>}
          {grid(e.photos, e.photoLabel ?? TYPE[e.type].t)}</div>; })}
    </section>)}
    {machPh.length > 0 && <section aria-label="Machine photos" className="space-y-2"><h3 className="px-1 text-sm font-semibold text-slate-700">The machine</h3>
      <div className="surface p-3">{grid(machPh, 'machine')}</div></section>}
  </>;
}

// batchNo: the run's own batch, so the Result sheet stays after the cycle ends and the machine is free (owner 19-12-2026)
// owner 20-12-2026: Result sheet + Maintenance history are quick buttons on top; the owner gets no "Work on this machine" heading or Floor screen
function Work({ actions, go, onFloor }: { m: Machine; actions: Act[]; go: (v: View) => void; onFloor: () => void }) {
  const { person, boot } = useSession();
  if (isOwner(person, boot)) return null;
  return <Section title="Work on this machine">
    {actions[0] && <div className="mb-2"><Button big full onClick={() => go(actions[0].view)}>{actions[0].label}</Button></div>}
    <List>{actions.slice(1).map((x) => <Row key={x.label} onClick={() => go(x.view)} lead={<ActIcon k={x.ic ?? 'floor'} />} title={x.label} sub={x.sub} />)}
      <Row onClick={onFloor} lead={<ActIcon k="floor" />} title="Floor screen" sub="The machine as the floor sees it" /></List>
  </Section>;
}
/** the run page before its rows arrive (owner 21-12-2026): the primary action, quick links, the run header from the floor snapshot, the work,
 *  and a slim loader where the Run Feed will be */
function RunShell({ m, actions, go, onFloor }: { m: Machine; actions: Act[]; go: (v: View) => void; onFloor: () => void }) {
  const [now] = useState(() => Date.now());   // the shell shows for a moment: one clock read
  const run = batchTag(m.batch, m.code)?.run ?? m.cycle?.run_no ?? null; const h = m.cycle ? depositionHours(m.cycle, now) : null;
  return <div className="space-y-4">
    <QuickLinks m={m} batchNo={m.batch?.batch_no ?? null} />
    <Card>
      <p className="flex flex-wrap items-center gap-2"><span className="flex min-w-0 text-xl"><BatchName machine={m.code} run={run ?? '—'} asTitle /></span>
        {m.cycle && <span className="rounded-lg bg-slate-500/10 px-2.5 py-1 text-sm font-semibold leading-none text-slate-800">Cycle {m.cycle.cycle_no}</span>}</p>
      <p className={`mt-1 text-base font-semibold ${m.cycle?.shutdown_at ? 'text-amber-800' : ''}`}>{m.cycle?.shutdown_at ? `Shut down ${when(m.cycle.shutdown_at)} · waiting for result` : machineStatusLabel(m)}
        {m.cycle && !m.cycle.shutdown_at && h !== null ? <span className="font-normal text-slate-600"> · {hhmm(h)}</span> : null}</p>
      {m.cycle && <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
        <Fact k="Started" wide><StartTime m={m} /></Fact>
        <Fact k="Recipe">{m.batch?.recipe ?? '—'}</Fact>
        <Fact k="Pieces">{m.batch?.total_pieces ?? '—'}{m.cycle.weight_entering ? ` · ${Number(m.cycle.weight_entering).toFixed(2)} ct` : ''}</Fact>
        <Fact k="Last reading">{m.last_reading ? ago(m.last_reading.taken_at, now) : 'none yet'}</Fact></dl>}
    </Card>
    <Work m={m} actions={actions} go={go} onFloor={onFloor} />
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
 *  Growth-side / Seed-side / Result photos (the first three result photos, in the order taken), the height grid and Print (owner 20-12-2026: no WhatsApp copy, the run is inspected in the app) */
function ResultCard({ m, cyc, base, batchNo, photos, urls, full }: { m: Machine; cyc: any; base: number | null; batchNo: string | null; photos: Photo[];
  urls: Record<string, string>; full: Record<string, string> }) {
  const [c, setC] = useState<any>(undefined); const [cells, setCells] = useState<EditCell[]>([]); const [again, setAgain] = useState(0);
  useEffect(() => {
    let stop = false; if (!batchNo) return;
    void supabase().rpc('batch_result', { p_q: batchNo }).then(({ data }) => {
      if (stop) return; setCells((data as any)?.cells ?? []); setC(((data as any)?.cycles ?? []).find((x: any) => x.cycle_id === cyc.id) ?? null); });
    return () => { stop = true; };
  }, [batchNo, cyc.id, again]);
  // keys are positions or piece / seed codes (alphanumeric): shown as they are, never Number(code) → NaN (owner 20-12-2026)
  const hs = Object.entries((c?.heights ?? {}) as Record<string, (number | null)[]>).map(([k, h]) => [k, num(h?.[1])] as const)
    .sort((x, y) => x[0].localeCompare(y[0], undefined, { numeric: true }));
  const fin = hs.map(([, h]) => h).filter((x): x is number => x !== null);
  const spread = fin.length > 1 ? Math.max(...fin) - Math.min(...fin) : null;
  const hours = num(c?.run_hours) ?? num(cyc.run_hours); const um = num(c?.growth_rate) ?? num(cyc.avg_growth_rate);
  const gain = gainCt(cyc) ?? (num(c?.final_wt) !== null && num(c?.initial_wt) !== null ? num(c.final_wt)! - num(c.initial_wt)! : null);
  const ctHr = gain !== null && hours ? gain / hours : null;
  const f = (x: number | null, d: number, u: string) => (x !== null ? `${x.toFixed(d)}${u}` : '—');
  return <div className="mt-3 space-y-3 rounded-xl bg-slate-500/10 p-3" aria-label="Result">
    {c && <ResultState c={c} cells={cells} onSaved={() => setAgain((n) => n + 1)} />}
    <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
      <Fact k="Growth">{f(um, 1, ' µm/h')}{um !== null && base !== null ? <span className={`ml-1 text-xs ${um >= base ? 'text-emerald-800' : 'text-amber-800'}`}>{um >= base ? '▲' : '▼'} vs {base.toFixed(1)}</span> : null}</Fact>
      <Fact k="Carats">{f(gain, 2, ' ct')} · {f(ctHr, 3, ' ct/hr')}</Fact>
      <Fact k="Deposition">{hours !== null ? `${hhmm(hours)} active` : '—'}</Fact>
      <Fact k="Moly height spread">{f(spread, 2, ' mm')}</Fact>
    </dl>
    {photos.length > 0 && <div className="grid grid-cols-3 gap-1.5">{photos.slice(0, 3).map((p, i) => <figure key={p.id}>
      <PhotoView src={urls[p.storage_path]} full={full[p.storage_path]} path={p.storage_path} lazy alt={`${m.code} ${['Growth side', 'Seed side', 'Result'][i]}`} className="block aspect-square w-full" />
      <figcaption className="text-center text-[11px] text-slate-600">{['Growth side', 'Seed side', 'Result'][i]}</figcaption></figure>)}</div>}
    {hs.length > 0 && <div className="grid grid-cols-6 gap-1 text-center text-[11px] tabular-nums" aria-label="Height grid">{hs.map(([k, h]) =>
      <span key={k} className="min-w-0 rounded bg-slate-500/10 px-0.5 py-1 text-slate-800"><span className="block truncate text-slate-500">{k}</span>{h !== null ? h.toFixed(2) : '—'}</span>)}</div>}
    {c === undefined && batchNo && <p className="text-xs text-slate-600">Loading heights…</p>}
    <div className="flex flex-wrap gap-2 print:hidden">
      <button type="button" onClick={() => print()} className="press h-10 rounded-xl bg-white px-3 text-sm font-semibold text-slate-800 ring-1 ring-slate-900/10">Print</button>
      {batchNo && <Link href={`/result?q=${encodeURIComponent(batchNo)}`} className="press inline-flex h-10 items-center rounded-xl bg-white px-3 text-sm font-semibold text-sky-800 ring-1 ring-slate-900/10">Result sheet →</Link>}
      <Link href={`/labels/packet?cycle=${cyc.id}`} className="press inline-flex h-10 items-center rounded-xl bg-white px-3 text-sm font-semibold text-slate-800 ring-1 ring-slate-900/10">Print packet label</Link>
    </div>
  </div>;
}

function Chip({ children, tone }: { children: React.ReactNode; tone?: 'sky' }) {
  return <span className={`rounded-lg px-2 py-1 text-xs tabular-nums ${tone === 'sky' ? 'bg-sky-500/10 text-sky-900' : 'bg-slate-500/10 text-slate-800'}`}>{children}</span>;
}
function Fact({ k, children, wide = false }: { k: string; children: React.ReactNode; /** the whole row (the start time and its Admin edit) */ wide?: boolean }) {
  return <div className={`min-w-0 ${wide ? 'col-span-2' : ''}`}><dt className="text-xs text-slate-600">{k}</dt><dd className="font-semibold leading-snug">{children}</dd></div>;
}
function Line({ k, children }: { k: string; children: React.ReactNode }) {
  return <div className="grid grid-cols-[8.5rem_1fr] gap-2 px-3 py-2.5"><dt className="text-slate-600">{k}</dt><dd className="font-medium text-slate-900">{children}</dd></div>;
}
function Fig({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="rounded-xl bg-slate-500/5 px-3 py-2"><dt className="text-xs text-slate-600">{k}</dt><dd className="text-lg font-semibold leading-tight tabular-nums">{v}</dd></div>;
}

/** the machine page's first screen: the owner and admin desks get the run view, the floor gets the next job (owner 14-12-2026) */
export function MachineHome({ m, floor, go }: { m: Machine; floor: Floor; go: (v: View) => void }) {
  const { person, boot } = useSession(); const [floorScreen, setFloorScreen] = useState(false); const [hist, setHist] = useState<string | null>(null);
  // Phase 6 (owner 20-12-2026): one run story for owner, admin, shift incharge and operator; the floor gets it while a run is on the machine
  const owner = person?.role === 'admin' || isOwner(person, boot) || m.state === 'operational';   // by role (21-12-2026), not the device's desk
  // a past run opened from "Last 10 runs" on a machine in Prep needed / Idle / Maintenance (owner 20-12-2026)
  if (hist) return <div className="space-y-3"><button type="button" onClick={() => setHist(null)} className="press min-h-11 text-sm font-semibold text-sky-700">← Back to {m.code} now</button>
    <OwnerMachine key={hist} m={m} go={go} onFloor={() => setHist(null)} initialPick={hist} /></div>;
  return owner && !floorScreen ? <OwnerMachine m={m} go={go} onFloor={() => setFloorScreen(true)} />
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
          {runs.slice(0, 10).map((x) => <option key={x.id} value={x.id}>{x.run_no || x.kodllin_job_no || day(x.start_at)} · c{x.cycle_no}{x.status === 'running' ? ' · running' : ''}</option>)}</select></label>
      <p className="text-xs text-slate-600">{when(c.start_at)} → {c.end_at ? when(c.end_at) : 'not ended'}{num(c.avg_growth_rate) !== null ? ` · ${Number(c.avg_growth_rate).toFixed(1)} µm/h` : ''}</p>
      <div className="flex gap-2">
        <button type="button" onClick={() => open(c.id)} className="press min-h-11 flex-1 rounded-xl bg-slate-900 px-3 text-sm font-semibold text-white">Open run</button>
        {c.batch_no && <Link href={`/result?q=${encodeURIComponent(c.batch_no)}`} className="press inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-white px-3 text-sm font-semibold text-sky-800 ring-1 ring-slate-900/10">Result sheet →</Link>}
      </div>
    </div>
  </Section>;
}
