'use client';
/* eslint-disable @typescript-eslint/no-explicit-any -- rows straight from the database */
// The data of the machine page's run story (OwnerMachine.tsx draws it).
import { useEffect, useReducer, useState } from 'react';
import type { Machine } from './floor';
import { photoLinks } from './photos';
import { num, type Reading, reportAsReading } from './runInsight';
import { supabase } from './supabase';

const avg = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x !== null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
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
const keep = <V,>(map: Map<string, V>, k: string, v: V) => { map.delete(k); map.set(k, v); if (map.size > 80) map.delete(map.keys().next().value as string); };
const PH = 'id, entity_id, entity_type, storage_path, kind, taken_at, created_by';
type Sb = ReturnType<typeof supabase>;
/** every per-run read that needs only the cycle id, its batch and its start: one round of parallel reads, then one more for the rows that hang off them */
async function fetchCore(sb: Sb, machineId: string, c: { id: string; batch_id: string | null; start_at: string | null }) {
  const [{ data: r }, { data: dr }, { data: b }, { data: cp }, { data: mp }, { data: ch }, { data: bc }, { data: lk }, { data: ht }, { data: fd }, { data: cl }] = await Promise.all([
    sb.rpc('readings_seen', { p_cycles: [c.id] }).order('taken_at'),   // 0194: the gases leave the database for the Owner only
    sb.from('defect_reports').select('id, at, defects, cells, defect_cells, events, note, plan, plan_hours, plans, person_id').eq('cycle_id', c.id).is('deleted_at', null).order('at'),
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
  const reports = asReports(dr ?? []);
  const [{ data: cs }, { data: sp }, { data: rp }, { data: rc }] = await Promise.all([
    clRun ? sb.from('checklist_run_steps').select('done_by_name').eq('run_id', clRun.id).is('deleted_at', null) : Promise.resolve({ data: [] as any[] }),
    feed?.stages.length ? sb.from('photos').select(PH).eq('entity_type', 'cycle_stage').in('entity_id', feed.stages.map((x: any) => x.id)).is('deleted_at', null) : Promise.resolve({ data: [] as any[] }),
    ids.length || reports.length ? sb.from('photos').select(PH).in('entity_type', ['reading', 'defect_report']).in('entity_id', [...ids.slice(-80), ...reports.map((x) => x.id)]).is('deleted_at', null) : Promise.resolve({ data: [] as any[] }),
    b?.recipe_id ? sb.from('recipes').select('name').eq('id', b.recipe_id).maybeSingle() : Promise.resolve({ data: null as any })]);
  return { key: c, readings, reports, b, ph: [...(cp ?? []), ...(rp ?? []), ...(mp ?? []), ...(sp ?? [])] as Photo[], ch: ch ?? [], bc: bc ?? [], lk: (lk ?? []) as any[], ht, feed, clRun, clSteps: cs ?? [], recipe: (rc as any)?.name ?? null };
}
const asReports = (dr: any[]) => dr.map((x) => ({ ...reportAsReading(x), cells: x.cells, defect_cells: x.defect_cells, defects: x.defects, note: x.note })) as Reading[];
function keepCore(cyc: any, raw: Omit<Raw, 'key'>, who: Record<string, string>) {
  // Pre-/Post-Leak of this run (pre tests are saved before the cycle exists) and its PE15 heat rounds
  const runNo = cyc.run_no ?? cyc.kodllin_job_no; const t0 = cyc.start_at ? Date.parse(cyc.start_at) : 0;
  const leaks = raw.lk.filter((x) => (x.cycle_no === cyc.cycle_no && x.run_no === runNo) || (!x.cycle_no && x.phase === 'pre' && t0 && Date.parse(x.at) <= t0 && t0 - Date.parse(x.at) < 48 * 3_600_000));
  const clBy = [...new Set(raw.clSteps.map((x: any) => x.done_by_name).filter(Boolean))].join(', ') || raw.clRun?.operator_name || null;
  const prev = CORE.get(cyc.id);
  keep(CORE, cyc.id, { feed: raw.feed, clean: raw.clRun ? { at: raw.clRun.completed_at, by: clBy, steps: raw.clSteps.length } : null, rd: raw.readings, reps: raw.reports,
    hist: prev?.hist ?? [], batch: raw.b ?? null, recipe: raw.recipe, ph: raw.ph, leaks, heat: (raw.ht as any)?.rounds ?? [], who,
    cells: { n: raw.bc.length, inMachine: raw.bc.filter((x: any) => !x.released_at).length, startH: avg(raw.ch.map((x: any) => num(x.start_height))) ?? avg(raw.bc.map((x: any) => num(x.start_height))) },
    urls: prev?.urls ?? {}, full: prev?.full ?? {}, now: Date.now() });
}

// Every machine's current run in one read (0152 run_pages; owner 23-12-2026, screen recording: the run card came 1.5 s after the page).
// Asked when the phone is idle after sign-in and when the Machines board opens, at most every 5 minutes, no timer. The page still
// reads its own machine afresh when it opens. A run the phone read itself after this was asked is newer and stays.
type Pages = { who: Record<string, string>; reasons: Record<string, string>; machines: any[] };
let pagesAt = 0, pagesBusy: Promise<void> | null = null;
export const warmRuns = (): Promise<void> => (pagesBusy ??= (async () => {
  if (!navigator.onLine || Date.now() - pagesAt < 5 * 60_000) return;
  const asked = Date.now(); const { data, error } = await supabase().rpc('run_pages');
  if (error || !data) return;   // e.g. 0152 not applied yet: the page asks for itself, as before
  pagesAt = asked; const p = data as Pages;
  for (const x of p.machines) {
    const cyc = (x.runs as any[]).find((c) => c.id === x.cycle_id); if (!cyc || (CORE.get(cyc.id)?.now ?? 0) > asked) continue;
    keep(RUNS, x.machine_id, { runs: x.runs, reasons: p.reasons });
    keepCore(cyc, { readings: x.r, reports: asReports(x.dr), b: x.b, ph: x.ph, ch: x.ch, bc: x.bc, lk: x.lk ?? [], ht: x.ht, feed: x.fd, clRun: x.cl, clSteps: x.cs, recipe: x.recipe }, p.who);
  }
})().catch(() => undefined).finally(() => { pagesBusy = null; }));

const sameStart = (a: string | null | undefined, b: string | null | undefined) => (a ? Date.parse(a) : 0) === (b ? Date.parse(b) : 0);

/** everything the run story shows about the machine's current (else last, else the picked) run. Owner 21-12-2026 ("Loading PE01's run…" stall):
 *  the running cycle in the floor snapshot is fetched at once, side by side with the runs list; names come from the people already on the phone;
 *  the 3,000-row baseline of past readings follows in the background; the last result is kept per cycle id and shown while it refreshes. */
export function useRunData(m: Machine, pick?: string | null, people?: { id: string; name: string }[]): RunData | null | undefined {
  const [, bump] = useReducer((x: number) => x + 1, 0); const [read, setRead] = useState('');   // the machine whose runs list this page has read itself
  useEffect(() => {
    let stop = false; const sb = supabase(); const tick = () => { if (!stop) bump(); };
    const g = !pick && m.cycle ? { id: m.cycle.id, batch_id: m.batch?.id ?? null, start_at: m.cycle.start_at } : null;
    const early = g ? fetchCore(sb, m.id, g) : null; early?.catch(() => undefined);
    void (async () => {
      const { data } = await sb.from('cycles').select('id, batch_id, cycle_no, run_no, kodllin_job_no, status, start_at, end_at, run_hours, avg_growth_rate, net_height, end_reason_id, avg_batch_height, started_by_name, weight_entering, output_weight, shutdown_at, shutdown_reason_id, shutdown_note, shutdown_by')
        .eq('machine_id', m.id).is('deleted_at', null).order('start_at', { ascending: false, nullsFirst: false }).limit(21);
      if (stop || !data) return;
      const list = data; setRead(m.id); keep(RUNS, m.id, { runs: list, reasons: RUNS.get(m.id)?.reasons ?? {} }); tick();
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
      keepCore(cyc, raw, { ...known, ...Object.fromEntries((pp ?? []).map((p: any) => [p.id, p.name])) });
      tick();
      const patch = (p: Partial<Core>) => { const c = CORE.get(cyc.id); if (c) { keep(CORE, cyc.id, { ...c, ...p }); tick(); } };
      // the machine's usual band per parameter (last 10 runs): in the background, it only adds "usual …" and the out-of-band flag
      const past = list.filter((c) => c.id !== cyc.id && c.status !== 'running').slice(0, 10).map((c) => c.id);
      if (past.length) void sb.rpc('readings_seen', { p_cycles: past }).select('id, taken_at, temp, moly_temp, power, ref_power, chamber, plenum, m_torr, h2, ch4, n2, o2, ar').limit(3000)
        .then(({ data: hr }) => { if (!stop && hr) patch({ hist: hr as Reading[] }); });
      const paths = [...new Set(raw.ph.map((p) => p.storage_path))];
      // previews only (owner 22-12-2026, iPhone half-drawn thumbnails): the full original is asked for when a photo is opened (PhotoView `path`)
      if (paths.length) void photoLinks(paths).then((urls) => { if (!stop) patch({ urls }); }).catch(() => undefined);   // offline: no photo
    })().catch(() => undefined);
    return () => { stop = true; };
  }, [m.id, pick]); // eslint-disable-line react-hooks/exhaustive-deps -- the snapshot's cycle and the people list seed the first read only

  const R = RUNS.get(m.id); if (!R) return undefined;
  const cyc = pickRun(R.runs, pick); if (!cyc) return null;
  // a copy from before this run started (or ended) is not shown as the current one: the page's own read follows
  if (!pick && read !== m.id && (m.cycle?.id ?? null) !== (cyc.status === 'running' ? cyc.id : null)) return undefined;
  const C = CORE.get(cyc.id);
  return C ? { cyc, runs: R.runs, reasons: R.reasons, ...C } : undefined;
}
const pickRun = (list: any[], pick?: string | null) => (pick && list.find((c) => c.id === pick)) || list.find((c) => c.status === 'running') || list[0] || null;
