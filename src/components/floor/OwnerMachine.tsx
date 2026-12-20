'use client';
/* eslint-disable @typescript-eslint/no-explicit-any -- rows straight from the database */
// Owner / admin machine page. Owner 15-12-2026: "the owner cannot easily understand what run is running, the details of the current run,
// the facts, the observations of the operator or supervisor, the photos, the parameters and their changes … well organised, not
// cluttered". So: one run card on top (what is running, how far, is it healthy, the floor's plan), then four tabs that each answer
// one question: This run (the facts and the latest from the floor) · Parameters (now, and every change) · Floor notes (what the
// operators and supervisors wrote, by day, with their photos) · Photos (by day and by moment, with the time and who took them).
// The data is loaded by useRunData; OwnerRun only draws, so it can be previewed. Read only, through the same rules as Running data.
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import ActIcon from '@/components/ActIcon';
import PhotoView from '@/components/PhotoView';
import { BatchName, Button, Card, List, Row, Section } from '@/components/ui';
import { batchTag } from '@/lib/batchName';
import { gainCt, whatsappText } from '@/lib/command';
import { depositionHours, type Floor, type Machine, STATE_LABEL } from '@/lib/floor';
import { photoLinks } from '@/lib/photos';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/lib/session';
import { Spark } from './RunningData';
import { fmtN, ISSUES, logging, machineEvents, num, planText, reportAsReading, paramRows, pieceHealth, projection, type Reading, remarkIssues, rpPct, verdict } from '@/lib/runInsight';
import Overview, { StartTime, type View } from './Overview';
import { deskOf, isOwner } from '@/lib/desk';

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
  cells: { n: number; inMachine: number; startH: number | null } | null; now: number };

/** everything the run story shows about the machine's current (else last, else the picked) run */
export function useRunData(m: Machine, pick?: string | null): RunData | null | undefined {
  const [cyc, setCyc] = useState<any | null | undefined>(undefined);
  const [runs, setRuns] = useState<any[]>([]); const [reasons, setReasons] = useState<Record<string, string>>({});
  const [d, setD] = useState<(Omit<RunData, 'cyc' | 'runs' | 'reasons' | 'urls' | 'full' | 'now'> & { for: string }) | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({}); const [full, setFull] = useState<Record<string, string>>({});
  const [now, setNow] = useState(0);

  useEffect(() => {
    const sb = supabase();
    void sb.from('cycles').select('id, batch_id, cycle_no, run_no, kodllin_job_no, status, start_at, end_at, run_hours, avg_growth_rate, net_height, end_reason_id, avg_batch_height, started_by_name, weight_entering, output_weight, shutdown_at, shutdown_reason_id, shutdown_note, shutdown_by')
      .eq('machine_id', m.id).is('deleted_at', null).order('start_at', { ascending: false, nullsFirst: false }).limit(21)
      .then(async ({ data }) => {
        const list = data ?? []; setRuns(list); setNow(Date.now()); setCyc((pick && list.find((c) => c.id === pick)) || (list.find((c) => c.status === 'running') ?? list[0] ?? null));
        const ids = [...new Set(list.flatMap((c) => [c.end_reason_id, c.shutdown_reason_id]).filter(Boolean))] as string[];
        if (ids.length) { const { data: cr } = await sb.from('closure_reasons').select('id, name').in('id', ids); setReasons(Object.fromEntries((cr ?? []).map((x: any) => [x.id, x.name]))); }
      });
  }, [m.id, pick]);

  useEffect(() => {
    if (!cyc) return;
    void (async () => {
      const sb = supabase(); const PH = 'id, entity_id, entity_type, storage_path, kind, taken_at, created_by';
      const past = runs.filter((c) => c.id !== cyc.id && c.status !== 'running').slice(0, 10).map((c) => c.id);
      const [{ data: r }, { data: dr }, { data: b }, { data: cp }, { data: mp }, { data: hr }, { data: ch }, { data: bc }, { data: lk }, { data: ht }] = await Promise.all([
        sb.from('readings').select('*').eq('cycle_id', cyc.id).is('deleted_at', null).order('taken_at'),
        sb.from('defect_reports').select('id, at, defects, cells, defect_cells, events, note, plan, plan_hours, person_id').eq('cycle_id', cyc.id).is('deleted_at', null).order('at'),
        sb.from('batches').select('batch_no, ident_run, total_pieces, total_weight, no_of_moly, moly_stacking_text, seed_size, seed_make, holder_size, deposition_area_pct, recipe_id, loaded_at').eq('id', cyc.batch_id).maybeSingle(),
        sb.from('photos').select(PH).eq('entity_type', 'cycle').eq('entity_id', cyc.id).is('deleted_at', null),
        sb.from('photos').select(PH).eq('entity_type', 'machine').eq('entity_id', m.id).is('deleted_at', null).order('taken_at', { ascending: false }).limit(8),
        past.length ? sb.from('readings').select('id, taken_at, temp, moly_temp, power, ref_power, chamber, plenum, m_torr, h2, ch4, n2, o2, ar').in('cycle_id', past).is('deleted_at', null).limit(3000) : Promise.resolve({ data: [] as any[] }),
        sb.from('cycle_cell_heights').select('start_height').eq('cycle_id', cyc.id),
        sb.from('batch_cells').select('start_height, released_at').eq('batch_id', cyc.batch_id).is('deleted_at', null),
        sb.rpc('leak_history', { p_machine: m.id, p_limit: 80 }), sb.rpc('heat_status', { p_cycle: cyc.id })]);
      const readings = (r ?? []) as Reading[]; const ids = readings.map((x) => x.id);
      const reports = (dr ?? []).map((x: any) => ({ ...reportAsReading(x), cells: x.cells, defect_cells: x.defect_cells, defects: x.defects, note: x.note })) as Reading[];
      const rp = ids.length || reports.length ? (await sb.from('photos').select(PH).in('entity_type', ['reading', 'defect_report']).in('entity_id', [...ids.slice(-80), ...reports.map((x) => x.id)]).is('deleted_at', null)).data ?? [] : [];
      const allPh = [...(cp ?? []), ...rp, ...(mp ?? [])] as Photo[];
      const people = [...new Set([...readings, ...reports].map((x) => x.created_by).concat(allPh.map((p) => p.created_by), [cyc.shutdown_by]).filter(Boolean))] as string[];
      const [{ data: pp }, { data: rc }] = await Promise.all([
        people.length ? sb.from('people').select('id, name').in('id', people) : Promise.resolve({ data: [] as any[] }),
        b?.recipe_id ? sb.from('recipes').select('name').eq('id', b.recipe_id).maybeSingle() : Promise.resolve({ data: null as any })]);
      const all = bc ?? [];
      // Pre-/Post-Leak of this run (pre tests are saved before the cycle exists) and its PE15 heat rounds
      const runNo = cyc.run_no ?? cyc.kodllin_job_no; const t0 = cyc.start_at ? Date.parse(cyc.start_at) : 0;
      const leaks = ((lk ?? []) as any[]).filter((x) => (x.cycle_no === cyc.cycle_no && x.run_no === runNo) || (!x.cycle_no && x.phase === 'pre' && t0 && Date.parse(x.at) <= t0 && t0 - Date.parse(x.at) < 48 * 3_600_000));
      setD({ for: cyc.id, rd: readings, reps: reports, hist: (hr ?? []) as Reading[], batch: b ?? null, recipe: rc?.name ?? null, ph: allPh, leaks, heat: (ht as any)?.rounds ?? [],
        who: Object.fromEntries((pp ?? []).map((p: any) => [p.id, p.name])),
        cells: { n: all.length, inMachine: all.filter((x: any) => !x.released_at).length, startH: avg((ch ?? []).map((x: any) => num(x.start_height))) ?? avg(all.map((x: any) => num(x.start_height))) } });
      const paths = [...new Set(allPh.map((p) => p.storage_path))];
      if (paths.length) { void photoLinks(paths).then(setUrls); void photoLinks(paths, 'original').then(setFull); }
    })();
  }, [cyc, runs, m.id]);

  if (cyc === undefined) return undefined;
  if (cyc === null) return null;
  return d && d.for === cyc.id ? { cyc, runs, reasons, ...d, urls, full, now } : undefined;
}

type Act = { label: string; sub?: string; view: View; ic?: string };
type Tab = 'story' | 'params' | 'photos';
type Entry = { id: string; at: string; type: 'reading' | 'defect' | 'start' | 'shutdown' | 'recipe' | 'leak' | 'heat'; tag?: string; by: string | null; lines: { t: string; tone?: 'red' | 'amber' | 'sky' | 'quote' }[];
  changes: { k: string; from: number; to: number }[]; photos: Photo[]; quiet: boolean };

export default function OwnerMachine({ m, go, onFloor }: { m: Machine; go: (v: View) => void; onFloor: () => void }) {
  const { can, person, boot } = useSession(); const [pick, setPick] = useState<string | null>(null); const d = useRunData(m, pick);
  const owner = isOwner(person, boot);   // owner 15-12-2026: the owner watches; readings, defects, shut down and photos are floor work
  // the floor steps an admin may also do here; everything else is on the floor screen
  const shut = m.state === 'operational' && !!m.cycle?.shutdown_at;
  const actions: Act[] = [];
  if (!owner && shut && can('floor.end_cycle')) actions.push({ label: 'Enter the result', sub: 'Chamber open · height of each piece, result photos', view: 'end', ic: 'result' });
  if (!owner && m.state === 'operational' && !shut && can('floor.reading')) actions.push({ label: 'Add reading', sub: 'Values pre-filled · photos inside', view: 'reading', ic: 'reading' });
  if (!owner && m.state === 'operational' && !shut && can('floor.reading')) actions.push({ label: 'Report a defect', sub: 'Dots, inclusion, cloud, crack, over heat …', view: 'defect', ic: 'defect' });
  if (!owner && m.state === 'operational' && !shut && can('floor.end_cycle')) actions.push({ label: 'Shut down', sub: 'Step 1 of End cycle · time, reason, photo', view: 'end', ic: 'end' });
  if (!owner && can('floor.photos')) actions.push({ label: 'Machine photos', sub: 'Take a photo of the machine', view: 'photos', ic: 'photos' });
  if (d === undefined) return <p className="surface p-4 text-sm text-slate-600">Loading {m.code}&apos;s run…</p>;
  if (d === null) return <><Card><p className="font-semibold">{m.code} · {STATE_LABEL[m.state]}</p><p className="text-sm text-slate-600">No run on this machine yet.</p></Card>
    <Work m={m} batchNo={m.batch?.batch_no ?? null} actions={actions} go={go} onFloor={onFloor} /></>;
  const current = !pick || d.cyc.id === m.cycle?.id || pick === d.runs[0]?.id;
  return <OwnerRun m={m} d={d} actions={current ? actions : []} go={go} onFloor={onFloor} startTime={m.cycle && current ? <StartTime m={m} /> : null} pick={setPick} />;
}

/** the owner page itself, drawn from RunData (no loading here) */
export function OwnerRun({ m, d, actions, go, onFloor, startTime, pick }: { m: Machine; d: RunData; actions: Act[]; go: (v: View) => void; onFloor: () => void; startTime?: React.ReactNode; pick?: (id: string) => void }) {
  const { cyc, runs, reasons, rd, reps, hist, who, ph, urls, full, batch, recipe, cells, now, leaks = [], heat = [] } = d;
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
    const hours = cyc.start_at ? (endMs - new Date(cyc.start_at).getTime()) / 3_600_000 : num(cyc.run_hours);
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
  }, [rd, reps, hist, cyc, cells, done, running, shutAt, now]);

  // one timeline of everything that happened in the run, oldest first: start, readings (with what changed), defect reports, recipe changes, shut down
  const entries = useMemo(() => {
    const out: Entry[] = [];
    if (cyc.start_at) out.push({ id: 'start', at: cyc.start_at, type: 'start', by: cyc.started_by_name ?? null, changes: [], photos: runPh.filter((p) => p.kind === 'plotting'), quiet: false,
      lines: [{ t: `Run started · cycle ${cyc.cycle_no}${recipe ? ` · recipe ${recipe}` : ''}` }] });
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
    for (const t of leaks) out.push({ id: `lk${t.id}`, at: t.at, type: 'leak', tag: t.phase === 'pre' ? 'Pre-Leak' : 'Post-Leak', by: t.by ?? null, changes: [], photos: [], quiet: false,
      lines: [{ t: `${t.phase === 'pre' ? 'Pre' : 'Post'}-leak test ${t.result === 'pass' ? 'passed' : 'FAILED'}${t.start_torr != null ? ` · ${t.start_torr}${t.end_torr != null ? ` → ${t.end_torr}` : ''} torr` : ''}`, tone: t.result === 'pass' ? undefined : 'red' }, ...(t.note ? [{ t: String(t.note), tone: 'quote' as const }] : [])] });
    for (const h of heat) out.push({ id: `ht${h.round}`, at: h.at, type: 'heat', tag: h.furnace ?? 'PE15', by: h.by ?? null, changes: [], photos: [], quiet: false,
      lines: [{ t: `Heat round ${h.round} · ${h.result === 'pass' ? 'stress removed' : 'stress remaining'}`, tone: h.result === 'pass' ? undefined : 'amber' }, ...(h.note ? [{ t: String(h.note), tone: 'quote' as const }] : [])] });
    if (shutAt) out.push({ id: 'shutdown', at: shutAt, type: 'shutdown', by: name(cyc.shutdown_by), changes: [], photos: runPh.filter((p) => p.kind === 'shutdown'), quiet: false,
      lines: [{ t: `Shut down · ${reasons[cyc.shutdown_reason_id] ?? m.cycle?.shutdown_reason_id ?? 'reason not loaded'}`, tone: 'amber' }, ...(cyc.shutdown_note ? [{ t: String(cyc.shutdown_note), tone: 'quote' as const }] : [])] });
    return out.sort((x, y) => x.at.localeCompare(y.at));
  }, [rd, reps, ph, who, cyc, recipe, shutAt, reasons, m.batch?.recipe_changes, leaks, heat]); // eslint-disable-line react-hooks/exhaustive-deps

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
      {/* floor roles keep their one primary action on top (owner 20-12-2026); the owner gets none (read only) */}
      {actions[0] && <Button big full onClick={() => go(actions[0].view)}>{actions[0].label}</Button>}
      {/* the pinned run card: what is running, how far it is, is it healthy, what the floor plans; an ended run shows its result */}
      <Card>
        <p className="flex flex-wrap items-center gap-2"><span className="flex min-w-0 text-xl"><BatchName machine={m.code} run={run ?? '—'} asTitle /></span>
          <span className="rounded-lg bg-slate-500/10 px-2.5 py-1 text-sm font-semibold leading-none text-slate-800">Cycle {cyc.cycle_no}</span>
          {pick && runs.length > 1 && <label className="ml-auto flex items-center gap-1 text-xs text-slate-600 print:hidden">Last 10 runs
            <select value={cyc.id} onChange={(e) => pick(e.target.value)} className="h-9 max-w-[8.5rem] rounded-lg border border-slate-300 bg-white px-1 text-sm text-slate-900">
              {runs.slice(0, 11).map((c) => <option key={c.id} value={c.id}>{c.run_no || c.kodllin_job_no || day(c.start_at)} · c{c.cycle_no}</option>)}</select></label>}</p>
        <p className={`mt-1 text-base font-semibold ${shutAt && running ? 'text-amber-800' : ''}`}>{status}{running && !shutAt && a.hours !== null ? <span className="font-normal text-slate-600"> · {Math.round(a.hours)} h</span> : null}</p>
        {a.hours !== null && a.pr.typical && running && <div className="mt-2">
          <div className="h-2 rounded-full bg-slate-500/15"><div className={`h-2 rounded-full ${shutAt ? 'bg-amber-500' : 'bg-sky-600'}`} style={{ width: `${a.pr.pct ?? 0}%` }} /></div>
          <p className="mt-1 flex justify-between text-xs text-slate-600"><span>Hour {Math.round(a.hours)} of about {Math.round(a.pr.typical)}</span>{!shutAt && a.pr.endAt && <span>usual end ~{day(a.pr.endAt)}</span>}</p></div>}
        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
          <Fact k="Started">{startTime ?? when(cyc.start_at)}</Fact>
          <Fact k="Recipe">{recipe ?? m.batch?.recipe ?? '—'}</Fact>
          <Fact k="Pieces">{pieces ?? '—'}{ctIn ? ` · ${ctIn.toFixed(2)} ct` : ''}</Fact>
          <Fact k="Last reading">{a.last ? `${ago(a.last.taken_at, now)}${lastBy ? ` · ${lastBy}` : ''}` : 'none yet'}</Fact>
          {running && m.cycle?.id === cyc.id && <Fact k="Deposition">{(depositionHours(m.cycle, now) ?? 0).toFixed(1)} h active</Fact>}
          {running && base !== null && <Fact k="Usual growth">{base.toFixed(1)} µm/h (last 10)</Fact>}
        </dl>
        {running && !shutAt && <div className={`mt-3 rounded-xl p-3 ${L.c}`} role="status">
          <p className="flex items-center gap-2 font-semibold"><span className={`h-2.5 w-2.5 rounded-full ${L.d}`} aria-hidden />{L.t}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">{v.reasons.slice(0, 3).map((x) => <li key={x}>{x}</li>)}</ul>
          {v.reasons.length > 3 && <p className="mt-1 text-xs">+{v.reasons.length - 3} more in Concerns below</p>}</div>}
        {!running && <ResultCard m={m} cyc={cyc} run={run} base={base} batchNo={batch?.batch_no ?? m.batch?.batch_no ?? null} photos={runPh.filter((p) => p.kind === 'result')} urls={urls} full={full} />}
        {running && a.planned && <p className="mt-2 rounded-xl bg-sky-500/10 p-3 text-sm text-sky-900"><b>Floor plan:</b> {planText(a.planned.plan as string, a.planned.plan_hours, a.planned.taken_at)}
          <span className="block text-xs">{when(a.planned.taken_at)}{byOf(a.planned) ? ` · ${byOf(a.planned)}` : ''}</span></p>}
      </Card>

      <div role="tablist" aria-label="Run page" className="sticky top-0 z-10 grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 p-1 shadow-sm ring-1 ring-slate-900/5 print:hidden">
        {([['story', 'Run story', notes.length], ['params', 'Parameters', a.vals.length], ['photos', 'Photos', photoCount]] as [Tab, string, number | null][]).map(([k, label, n]) =>
          <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`min-h-12 rounded-xl px-0.5 text-[12.5px] font-semibold leading-tight ${tab === k ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-900/10' : 'text-slate-600'}`}>
            {label}{n !== null && <span className="block text-[11px] font-normal tabular-nums">{n}</span>}</button>)}
      </div>

      {tab === 'story' && <div role="tabpanel" aria-label="Run story" className="space-y-5">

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

        <Section title="Feed"><div className="space-y-3"><Notes entries={notes} quiet={quiet} all={entries} urls={urls} full={full} code={m.code} now={now} /></div></Section>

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
          <div className="surface grid grid-cols-3 gap-2 p-3">
            <Fig k="Grown so far" v={a.pr.grown !== null ? `${a.pr.grown.toFixed(2)} mm` : '—'} />
            <Fig k="Height now" v={a.pr.heightNow !== null ? `${a.pr.heightNow.toFixed(2)} mm` : '—'} />
            <Fig k="At usual end" v={a.pr.heightEnd !== null ? `${a.pr.heightEnd.toFixed(2)} mm` : '—'} /></div>
          <p className="mt-1 px-1 text-xs text-slate-600">At {m.code}&apos;s usual {a.pr.rate.toFixed(1)} µm an hour. The real heights are measured at the result.</p>
        </Section>}

        {done.length > 0 && <Section title={`${m.code}'s last ${done.length} runs`}>
          <div className="surface p-3">
            <ul className="space-y-1.5">{done.map((c) => { const max = Math.max(1, ...done.map((x) => num(x.avg_growth_rate) ?? 0));
              return <li key={c.id} className="grid grid-cols-[5.5rem_1fr_2.75rem] items-center gap-2 text-xs">
                <span className="truncate">{c.run_no || c.kodllin_job_no || day(c.start_at)} · c{c.cycle_no}</span>
                <span className="min-w-0"><span className="block h-2.5 rounded-full bg-slate-500/15"><span className="block h-2.5 rounded-full bg-sky-600" style={{ width: `${((num(c.avg_growth_rate) ?? 0) / max) * 100}%` }} /></span>
                  <span className="block truncate text-slate-600">{num(c.run_hours) ? `${Math.round(num(c.run_hours)!)} h` : '— h'} · {reasons[c.end_reason_id] ?? 'end reason not written'}</span></span>
                <span className="text-right tabular-nums">{num(c.avg_growth_rate) !== null ? Number(c.avg_growth_rate).toFixed(1) : '—'}</span></li>; })}</ul>
            <p className="mt-2 text-xs text-slate-600">Bar and number: growth in µm an hour, newest run first.</p>
          </div>
        </Section>}

        <Work m={m} batchNo={batch?.batch_no ?? m.batch?.batch_no ?? null} actions={actions} go={go} onFloor={onFloor} />
      </div>}

      {tab === 'params' && <div role="tabpanel" aria-label="Parameters" className="space-y-5">
        <Section title="Now, and since the start" action={a.last && <span className="text-xs text-slate-600">{when(a.last.taken_at)}</span>}>
          {a.vals.length ? <ul className="surface divide-y divide-slate-500/10">
            {FLOOR_PARAMS.map((p) => { const r = a.rows.find((x) => x.key === p.key); if (!r) return null;
              const set = 'set' in p ? num(a.last?.[p.set]) : null; const moved = r.start !== null && r.now !== null && r.now !== r.start;
              return <li key={p.key} className="grid grid-cols-[1fr_auto] items-center gap-x-3 p-3">
                <div className="min-w-0">
                  <p className="text-xs text-slate-600">{p.label}{set !== null ? ` · set ${fmtN(set)}` : ''}</p>
                  <p className={`text-xl font-semibold tabular-nums ${r.out ? 'text-amber-800' : ''}`}>{r.now !== null ? fmtN(r.now) : '—'}<span className="text-xs font-normal text-slate-600"> {p.unit}</span>
                    {moved && <span className="ml-2 text-xs font-medium text-slate-700">{r.now! > r.start! ? '▲' : '▼'} from {fmtN(r.start!)}</span>}</p>
                  <p className="text-xs text-slate-600">{r.changes ? `changed ${r.changes}×` : 'not changed'}{r.lo !== null && r.hi !== null && r.lo !== r.hi ? ` · ${fmtN(r.lo)}–${fmtN(r.hi)} in this run` : ''}{r.band ? ` · usual ${fmtN(r.band.lo)}–${fmtN(r.band.hi)}` : ''}</p>
                  {r.out && <p className="text-xs font-semibold text-amber-800">{r.out === 'high' ? 'Above' : 'Below'} this machine&apos;s usual</p>}</div>
                <Spark values={r.series} /></li>; })}
          </ul> : <p className="surface p-3 text-sm text-slate-700">No reading with values in this run yet.</p>}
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
  leak: { t: 'Leak test', c: 'bg-violet-500/10 text-violet-900' }, heat: { t: 'PE15', c: 'bg-amber-400/15 text-amber-900' } } as const;
const TONE = { red: 'font-semibold text-red-800', amber: 'text-amber-800', sky: 'font-semibold text-sky-800', quote: 'text-slate-900' } as const;

// a WhatsApp-style message (owner 20-12-2026): who + time, the text, parameter-change chips, a 3-photo strip
function EntryCard({ e, urls, full, code, now }: { e: Entry; urls: Record<string, string>; full: Record<string, string>; code: string; now: number }) {
  return <div className="surface mr-6 space-y-1.5 rounded-2xl rounded-tl-sm p-3">
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600"><span className={`rounded px-1.5 py-0.5 font-semibold ${TYPE[e.type].c}`}>{e.tag ?? TYPE[e.type].t}</span>
      <span className="tabular-nums">{clock(e.at)}</span>{e.by && <span>· {e.by}</span>}<span className="ml-auto">{ago(e.at, now)}</span></p>
    {e.lines.map((l, i) => <p key={i} className={`text-[15px] leading-snug ${l.tone ? TONE[l.tone] : 'text-slate-800'}`}>{l.tone === 'quote' ? `“${l.t}”` : l.t}</p>)}
    {e.changes.length > 0 && <div className="flex flex-wrap gap-1.5">{e.changes.map((c) => <Chip key={c.k}>{keyLabel(c.k)} {fmtN(c.from)} → <b>{fmtN(c.to)}</b></Chip>)}</div>}
    {e.photos.length > 0 && <div className="grid grid-cols-3 gap-1.5 pt-1">{e.photos.slice(0, 3).map((p) => <PhotoView key={p.id} src={urls[p.storage_path]} full={full[p.storage_path]} alt={`${code} ${TYPE[e.type].t} ${when(p.taken_at)}`} className="block aspect-square w-full" />)}</div>}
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
  const grid = (ps: Photo[], label: string) => <div className="grid grid-cols-3 gap-2">{ps.map((p) => <PhotoView key={p.id} src={urls[p.storage_path]} full={full[p.storage_path]} alt={`${code} ${label} ${when(p.taken_at)}`} className="block aspect-square w-full" />)}</div>;
  if (!withPh.length && !machPh.length) return <p className="surface p-3 text-sm text-slate-700">No photos in this run yet.</p>;
  return <>
    {days.map((g) => <section key={g.k} aria-label={`Photos ${dayName(g.at, now)}`} className="space-y-2">
      <h3 className="px-1 text-sm font-semibold text-slate-700">{dayName(g.at, now)}</h3>
      {g.e.map((e) => { const by = e.by ?? (e.photos[0]?.created_by ? who[e.photos[0].created_by] : null);
        return <div key={e.id} className="surface space-y-2 p-3">
          <p className="flex flex-wrap items-center gap-x-2 text-xs text-slate-600"><span className={`rounded px-1.5 py-0.5 font-semibold ${TYPE[e.type].c}`}>{e.type === 'start' ? 'Plotting' : TYPE[e.type].t}</span>
            <span className="tabular-nums">{clock(e.at)}</span>{by && <span>· {by}</span>}<span className="ml-auto">{e.photos.length} photo{e.photos.length > 1 ? 's' : ''}</span></p>
          {e.lines.find((l) => l.tone === 'quote') && <p className="text-sm text-slate-800">“{e.lines.find((l) => l.tone === 'quote')!.t}”</p>}
          {grid(e.photos, TYPE[e.type].t)}</div>; })}
    </section>)}
    {machPh.length > 0 && <section aria-label="Machine photos" className="space-y-2"><h3 className="px-1 text-sm font-semibold text-slate-700">The machine</h3>
      <div className="surface p-3">{grid(machPh, 'machine')}</div></section>}
  </>;
}

// batchNo: the run's own batch, so the Result sheet stays after the cycle ends and the machine is free (owner 19-12-2026)
function Work({ m, batchNo, actions, go, onFloor }: { m: Machine; batchNo: string | null; actions: Act[]; go: (v: View) => void; onFloor: () => void }) {
  return <Section title="Work on this machine">
    <List>{actions.map((x) => <Row key={x.label} onClick={() => go(x.view)} lead={<ActIcon k={x.ic ?? 'floor'} />} title={x.label} sub={x.sub} />)}
      {batchNo && <Row href={`/result?q=${encodeURIComponent(batchNo)}`} lead={<ActIcon k="result" />} title="Result sheet" sub="Growth, weights and heights per run" />}
      <Row href={`/maintenance?machine=${m.code}`} lead={<ActIcon k="history" />} title="Maintenance history" sub="Parts & serial numbers, hours, repairs" />
      <Row onClick={onFloor} lead={<ActIcon k="floor" />} title="Floor screen" sub="The machine as the floor sees it" /></List>
  </Section>;
}

/** an ended run's pinned result card (owner 19/20-12-2026): growth vs the last-10 baseline, ct/hr, deposition hours, moly height spread,
 *  Growth-side / Seed-side / Result photos (the first three result photos, in the order taken), the height grid, Print and WhatsApp copy */
function ResultCard({ m, cyc, run, base, batchNo, photos, urls, full }: { m: Machine; cyc: any; run: string | null; base: number | null; batchNo: string | null; photos: Photo[];
  urls: Record<string, string>; full: Record<string, string> }) {
  const [c, setC] = useState<any>(undefined); const [copied, setCopied] = useState(false);
  useEffect(() => {
    let stop = false; if (!batchNo) return;
    void supabase().rpc('batch_result', { p_q: batchNo }).then(({ data }) => {
      if (!stop) setC(((data as any)?.cycles ?? []).find((x: any) => x.cycle_id === cyc.id) ?? null); });
    return () => { stop = true; };
  }, [batchNo, cyc.id]);
  const hs = Object.entries((c?.heights ?? {}) as Record<string, (number | null)[]>).map(([k, h]) => [Number(k), h?.[1] != null ? Number(h[1]) : null] as const).sort((x, y) => x[0] - y[0]);
  const fin = hs.map(([, h]) => h).filter((x): x is number => x !== null);
  const spread = fin.length > 1 ? Math.max(...fin) - Math.min(...fin) : null;
  const hours = num(c?.run_hours) ?? num(cyc.run_hours); const um = num(c?.growth_rate) ?? num(cyc.avg_growth_rate);
  const gain = gainCt(cyc) ?? (num(c?.final_wt) !== null && num(c?.initial_wt) !== null ? num(c.final_wt)! - num(c.initial_wt)! : null);
  const ctHr = gain !== null && hours ? gain / hours : null;
  const f = (x: number | null, d: number, u: string) => (x !== null ? `${x.toFixed(d)}${u}` : '—');
  const text = whatsappText({ machine: m.code, run, cycle: cyc.cycle_no, hours, umH: um, base, ctHr, gain, spread, pieces: hs.length || null });
  return <div className="mt-3 space-y-3 rounded-xl bg-slate-500/10 p-3" aria-label="Result">
    <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
      <Fact k="Growth">{f(um, 1, ' µm/h')}{um !== null && base !== null ? <span className={`ml-1 text-xs ${um >= base ? 'text-emerald-800' : 'text-amber-800'}`}>{um >= base ? '▲' : '▼'} vs {base.toFixed(1)}</span> : null}</Fact>
      <Fact k="Carats">{f(gain, 2, ' ct')} · {f(ctHr, 3, ' ct/hr')}</Fact>
      <Fact k="Deposition">{f(hours, 1, ' h active')}</Fact>
      <Fact k="Moly height spread">{f(spread, 2, ' mm')}</Fact>
    </dl>
    {photos.length > 0 && <div className="grid grid-cols-3 gap-1.5">{photos.slice(0, 3).map((p, i) => <figure key={p.id}>
      <PhotoView src={urls[p.storage_path]} full={full[p.storage_path]} alt={`${m.code} ${['Growth side', 'Seed side', 'Result'][i]}`} className="block aspect-square w-full" />
      <figcaption className="text-center text-[11px] text-slate-600">{['Growth side', 'Seed side', 'Result'][i]}</figcaption></figure>)}</div>}
    {hs.length > 0 && <div className="grid grid-cols-6 gap-1 text-center text-[11px] tabular-nums" aria-label="Height grid">{hs.map(([k, h]) =>
      <span key={k} className="rounded bg-slate-500/10 px-0.5 py-1 text-slate-800"><span className="block text-slate-500">{k}</span>{h !== null ? h.toFixed(2) : '—'}</span>)}</div>}
    {c === undefined && batchNo && <p className="text-xs text-slate-600">Loading heights…</p>}
    <div className="flex flex-wrap gap-2 print:hidden">
      <button type="button" onClick={() => print()} className="press h-10 rounded-xl bg-white px-3 text-sm font-semibold text-slate-800 ring-1 ring-slate-900/10">Print</button>
      <button type="button" onClick={() => { void navigator.clipboard?.writeText(text).then(() => setCopied(true)); }} className="press h-10 rounded-xl bg-white px-3 text-sm font-semibold text-emerald-800 ring-1 ring-slate-900/10">{copied ? 'Copied ✓' : 'Copy WhatsApp Summary'}</button>
      {batchNo && <Link href={`/result?q=${encodeURIComponent(batchNo)}`} className="press inline-flex h-10 items-center rounded-xl bg-white px-3 text-sm font-semibold text-sky-800 ring-1 ring-slate-900/10">Result sheet →</Link>}
    </div>
  </div>;
}

function Chip({ children, tone }: { children: React.ReactNode; tone?: 'sky' }) {
  return <span className={`rounded-lg px-2 py-1 text-xs tabular-nums ${tone === 'sky' ? 'bg-sky-500/10 text-sky-900' : 'bg-slate-500/10 text-slate-800'}`}>{children}</span>;
}
function Fact({ k, children }: { k: string; children: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-xs text-slate-600">{k}</dt><dd className="font-semibold leading-snug">{children}</dd></div>;
}
function Line({ k, children }: { k: string; children: React.ReactNode }) {
  return <div className="grid grid-cols-[8.5rem_1fr] gap-2 px-3 py-2.5"><dt className="text-slate-600">{k}</dt><dd className="font-medium text-slate-900">{children}</dd></div>;
}
function Fig({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="rounded-xl bg-slate-500/5 px-3 py-2"><dt className="text-xs text-slate-600">{k}</dt><dd className="text-lg font-semibold leading-tight tabular-nums">{v}</dd></div>;
}

/** the machine page's first screen: the owner and admin desks get the run view, the floor gets the next job (owner 14-12-2026) */
export function MachineHome({ m, floor, go }: { m: Machine; floor: Floor; go: (v: View) => void }) {
  const { person, boot } = useSession(); const [floorScreen, setFloorScreen] = useState(false);
  // Phase 6 (owner 20-12-2026): one run story for owner, admin, shift incharge and operator; the floor gets it while a run is on the machine
  const owner = ['owner', 'admin'].includes(deskOf(person, boot)) || m.state === 'operational';
  return owner && !floorScreen ? <OwnerMachine m={m} go={go} onFloor={() => setFloorScreen(true)} /> : <Overview m={m} floor={floor} go={go} />;
}
