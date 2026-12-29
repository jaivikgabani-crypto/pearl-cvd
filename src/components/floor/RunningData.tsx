'use client';
/* eslint-disable @typescript-eslint/no-explicit-any -- rows straight from the database */
// Machine running data (owner 14-12-2026): "admin and owner should be able to see machine running data from the readings,
// the changes in parameters, images uploaded in a reading, who made the reading, details about the run like pcs, moly etc;
// operator and supervisor on the machine can log readings and also see this running analysis". Read only, needs machines.view
// (all floor roles have it). Each reading shows what changed since the one before it (amber), its photos and who took it.
import { useEffect, useMemo, useRef, useState } from 'react';
import PhotoView from '@/components/PhotoView';
import { Empty, Loading, Section, Stat } from '@/components/ui';
import type { Machine } from '@/lib/floor';
import { photoLinks } from '@/lib/photos';
import { isOwner } from '@/lib/desk';
import { GAS_KEYS, useRecipesHidden, withoutGases } from '@/lib/recipeLock';
import { useSession } from '@/lib/session';
import { plansText } from '@/lib/shiftHandover';
import { defectLines } from '@/lib/saved';
import { memItem } from '@/lib/answer';
import { memGet } from '@/lib/db';
import { supabase } from '@/lib/supabase';
import LeakHistory from './LeakHistory';

export const FIELDS: [key: string, label: string, unit?: string][] = [
  ['temp', 'Temp', '°C'], ['power', 'Power', 'W'], ['ref_power', 'RP'], ['chamber_set', 'Chamber set'], ['chamber', 'Chamber'],
  ['plenum_set', 'Plenum set'], ['plenum', 'Plenum'], ['h2', 'H2', 'sccm'], ['ch4', 'CH4'], ['o2', 'O2'], ['n2', 'N2'], ['ar', 'Ar'],
  ['m_torr', 'Pressure', 'mTorr'], ['moly_temp', 'Moly temp', '°C'], ['moly_h', 'Moly H', 'mm'], ['total_pcs', 'Pcs'], ['size', 'Size', 'mm']];
/** the recipe's gases: with the recipe name, an unlocked Owner's only (28-12-2026, 0193) */
const GASES: string[] = [...GAS_KEYS];
const TRENDS = ['temp', 'power', 'chamber', 'plenum', 'h2', 'moly_temp'];
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const hrs = (a?: string | null, b?: string | null) => (a ? Math.max(0, ((b ? new Date(b) : new Date()).getTime() - new Date(a).getTime()) / 3_600_000) : null);
const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v));

/** A small line of one parameter over the run (no axes: min / max / last are written beside it). */
export function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return <span className="text-xs text-slate-500">—</span>;
  const lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1, w = 120, h = 28;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * w).toFixed(1)},${(h - 2 - ((v - lo) / span) * (h - 4)).toFixed(1)}`).join(' ');
  return <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden className="text-slate-900"><polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /></svg>;
}

export default function RunningData({ m }: { m: Machine }) {
  const { person, boot } = useSession(); const hidden = useRecipesHidden(); const owner = isOwner(person, boot) && !hidden;
  const picked = useRef(false); const [kept0] = useState<string>(() => memGet<any[]>(`run_list:${m.id}`)?.[0]?.id ?? '');
  const [cycles, setCycles] = useState<any[] | null>(() => memGet<any[]>(`run_list:${m.id}`) ?? null); const [pick, setPick] = useState<string>(kept0);
  const [d, setD] = useState<{ batch: any; recipe: string | null; readings: any[]; reports: any[]; who: Record<string, string>; dev: Record<string, string>; photos: any[] } | null>(() => memGet<any>(`run_data:${pick}`) ?? null);
  const [machinePh, setMachinePh] = useState<any[]>([]); const [urls, setUrls] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const sb = supabase();
    void sb.from('cycles').select('id, batch_id, cycle_no, run_no, kodllin_job_no, status, start_at, end_at, run_hours, avg_growth_rate, started_by_name, ended_by_name')
      .eq('machine_id', m.id).is('deleted_at', null).order('start_at', { ascending: false, nullsFirst: false }).limit(30)
      .then(({ data, error }) => { if (error) return setErr(error.message); memItem(`run_list:${m.id}`, data ?? []); setCycles(data ?? []);
        // opened from the kept list: move on to the newest run, unless another one was picked by hand
        const newest = data?.[0]?.id ?? ''; if (kept0 && kept0 !== newest) setD((x) => (picked.current ? x : memGet<any>(`run_data:${newest}`) ?? null)); if (!picked.current) setPick(newest); });
    void sb.from('photos').select('id, storage_path, kind, taken_at').eq('entity_type', 'machine').eq('entity_id', m.id).is('deleted_at', null)
      .order('taken_at', { ascending: false }).limit(36).then(({ data }) => setMachinePh(data ?? []));
  }, [m.id]);

  const cyc = cycles?.find((c) => c.id === pick);
  useEffect(() => {
    if (!cyc) return; let gone = false;
    void (async () => {
      const sb = supabase();
      const [{ data: b }, { data: rd, error }, { data: cp }, { data: dr }] = await Promise.all([
        sb.from('batches').select('batch_no, ident_run, total_pieces, total_weight, no_of_moly, moly_stacking_text, seed_size, seed_make, holder_size, recipe_id, loaded_at').eq('id', cyc.batch_id).maybeSingle(),
        sb.from('readings').select('*').eq('cycle_id', cyc.id).is('deleted_at', null).order('taken_at'),
        sb.from('photos').select('id, entity_id, entity_type, storage_path, kind, taken_at').eq('entity_type', 'cycle').eq('entity_id', cyc.id).is('deleted_at', null),
        sb.from('defect_reports').select('id, at, defects, cells, defect_cells, events, note, plan, plan_hours, plans, person_id').eq('cycle_id', cyc.id).is('deleted_at', null).order('at')]);
      if (error) return setErr(error.message);
      const readings = rd ?? []; const ids = readings.map((r: any) => r.id);
      const reports = dr ?? [];
      const people = [...new Set([...readings.map((r: any) => r.created_by), ...reports.map((x: any) => x.person_id)].filter(Boolean))] as string[];
      const devs = [...new Set(readings.map((r: any) => r.device_id).filter(Boolean))] as string[];
      const [{ data: rp }, { data: pp }, { data: dv }, { data: rc }] = await Promise.all([
        ids.length ? sb.from('photos').select('id, entity_id, entity_type, storage_path, kind, taken_at').eq('entity_type', 'reading').in('entity_id', ids).is('deleted_at', null) : Promise.resolve({ data: [] as any[] }),
        people.length ? sb.from('people').select('id, name').in('id', people) : Promise.resolve({ data: [] as any[] }),
        devs.length ? sb.from('devices').select('id, label').in('id', devs) : Promise.resolve({ data: [] as any[] }),
        b?.recipe_id ? sb.from('recipes').select('name').eq('id', b.recipe_id).maybeSingle() : Promise.resolve({ data: null as any })]);
      const got = { batch: b, recipe: rc?.name ?? null, readings, reports, photos: [...(cp ?? []), ...(rp ?? [])],
        who: Object.fromEntries((pp ?? []).map((p: any) => [p.id, p.name])), dev: Object.fromEntries((dv ?? []).map((x: any) => [x.id, x.label])) };
      memItem(`run_data:${cyc.id}`, got); if (!gone) setD(got);
    })();
    return () => { gone = true; };
  }, [cyc]);

  // signed links for every photo on screen (previews; a tap opens the original)
  const [full] = useState<Record<string, string>>({});   // originals: asked for on open (PhotoView path)
  useEffect(() => {
    const paths = [...new Set([...(d?.photos ?? []), ...machinePh].map((p) => p.storage_path))].filter((p) => !urls[p]);
    if (!paths.length) return;
    void photoLinks(paths).then((u) => setUrls((x) => ({ ...x, ...u }))).catch(() => undefined);   // offline: no photo
    // the full originals only when a photo is opened (PhotoView path), not for every thumbnail (owner 22-12-2026)
  }, [d, machinePh]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => FIELDS.filter(([k]) => (owner || !GASES.includes(k)) && d?.readings.some((r) => num(r[k]) !== null)), [d, owner]);
  if (err) return <p role="alert" className="m-4 rounded-xl bg-red-50 p-3 text-sm text-red-800">{err}</p>;
  if (!cycles) return <Loading text="Loading running data…" />;
  if (!cycles.length) return <Empty>No runs on {m.code} yet.</Empty>;

  const hours = cyc?.run_hours ?? hrs(cyc?.start_at, cyc?.end_at);
  const runName = d?.batch?.ident_run || cyc?.run_no || cyc?.kodllin_job_no || d?.batch?.batch_no || '—';
  const readingPhotos = (id: string) => (d?.photos ?? []).filter((p) => p.entity_type === 'reading' && p.entity_id === id);
  const growthRuns = cycles.filter((c) => c.avg_growth_rate !== null).slice(0, 10);
  const maxRate = Math.max(1, ...growthRuns.map((c) => Number(c.avg_growth_rate)));

  return (
    <div className="space-y-4 p-4">
      <LeakHistory machineId={m.id} title={`Pre-leak & post-leak · ${m.code}`} open />
      <label className="block text-sm font-medium">Run
        <select className="mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3" value={pick} onChange={(e) => { picked.current = true; setD(memGet<any>(`run_data:${e.target.value}`) ?? null); setPick(e.target.value); }} aria-label="Pick a run">
          {cycles.map((c) => <option key={c.id} value={c.id}>{c.status === 'running' ? 'Now · ' : ''}{c.run_no || c.kodllin_job_no || 'Run'} · cycle {c.cycle_no} · {when(c.start_at)}</option>)}
        </select></label>

      <Section title="Run details">
        {!d ? <Loading inline /> : <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Stat label="Run" value={runName} sub={`Cycle ${cyc?.cycle_no ?? '—'} · ${cyc?.status === 'running' ? 'growing now' : cyc?.status ?? ''}`} />
          <Stat label="Hours" value={hours !== null && hours !== undefined ? Number(hours).toFixed(1) : '—'} sub={`from ${when(cyc?.start_at)}${cyc?.end_at ? ` to ${when(cyc.end_at)}` : ''}`} />
          <Stat label="Pieces" value={d.batch?.total_pieces ?? '—'} sub={d.batch?.total_weight ? `${d.batch.total_weight} ct` : undefined} />
          <Stat label="Moly" value={d.batch?.no_of_moly ?? '—'} sub={d.batch?.moly_stacking_text ?? undefined} />
          <Stat label="Seed size" value={d.batch?.seed_size ?? '—'} sub={d.batch?.seed_make ?? undefined} />
          {owner ? <Stat label="Recipe" value={d.recipe ?? '—'} sub={cyc?.avg_growth_rate ? `growth ${Number(cyc.avg_growth_rate).toFixed(2)} µm/h` : undefined} />
            : <Stat label="Growth" value={cyc?.avg_growth_rate ? `${Number(cyc.avg_growth_rate).toFixed(2)} µm/h` : '—'} />}
          <Stat label="Started by" value={cyc?.started_by_name ?? '—'} sub={cyc?.ended_by_name ? `ended by ${cyc.ended_by_name}` : undefined} />
          <Stat label="Readings" value={d.readings.length} sub={d.readings.length ? `last ${when(d.readings.at(-1)?.taken_at)}` : undefined} />
        </div>}
      </Section>

      {d && d.readings.length > 1 && <Section title="Trends this run">
        <ul className="divide-y divide-slate-100 rounded-2xl bg-white shadow-sm">
          {TRENDS.filter((k) => shown.some(([s]) => s === k)).map((k) => {
            const vals = d.readings.map((r) => num(r[k])).filter((v): v is number => v !== null); const f = FIELDS.find(([x]) => x === k)!;
            return <li key={k} className="flex items-center justify-between gap-3 p-3">
              <div className="min-w-0"><div className="text-sm font-semibold">{f[1]}</div>
                <div className="text-xs text-slate-500">now {vals.at(-1) ?? '—'} · min {Math.min(...vals)} · max {Math.max(...vals)} {f[2] ?? ''}</div></div>
              <Spark values={vals} /></li>;
          })}
        </ul></Section>}

      {/* owner 14-12-2026: the floor sees what was marked in the run (defects, plans, observations), not only the owner */}
      {d && (d.reports.length > 0 || d.readings.some((r) => r.plan)) && <Section title="Marked in this run">
        <ol className="space-y-2">{[...d.reports.map((x) => ({ at: x.at, by: x.person_id, rep: x as any })), ...d.readings.filter((r) => r.plan && !d.reports.some((x) => Math.abs(new Date(x.at).getTime() - new Date(r.taken_at).getTime()) < 120_000)).map((r) => ({ at: r.taken_at, by: r.created_by, rep: null, r }))]
          .sort((x, y) => y.at.localeCompare(x.at)).map((x, i) => {
            const lines = x.rep ? [...defectLines(x.rep), ...(x.rep.plan ? [{ text: `Plan: ${plansText(x.rep, x.rep.at)}`, tone: 'sky' as const }] : [])]
              : [{ text: `Plan: ${plansText((x as any).r, x.at)}`, tone: 'sky' as const }];
            return <li key={i} className={`rounded-2xl bg-white p-3 shadow-sm ${x.rep ? 'ring-1 ring-inset ring-red-500/30' : ''}`}>
              <p className="flex justify-between gap-2 text-sm"><span className="font-semibold">{x.rep ? 'Defect report' : 'Plan'} · {when(x.at)}</span><span className="text-xs text-slate-500">{(x.by && d.who[x.by]) || ''}</span></p>
              <ul className="mt-1.5 space-y-1">{lines.map((l, j) => <li key={j} className={`rounded-lg px-2 py-1 text-sm font-medium ${l.tone === 'red' ? 'bg-red-500/10 text-red-800' : l.tone === 'amber' ? 'bg-amber-400/15 text-amber-900' : l.tone === 'sky' ? 'bg-slate-500/10 text-slate-900' : 'text-slate-700'}`}>{l.text}</li>)}</ul></li>; })}</ol>
      </Section>}

      <Section title={`Readings (${d?.readings.length ?? 0})`}>
        {!d ? <Loading inline /> : !d.readings.length ? <Empty>No readings in this run.</Empty> : <ol className="space-y-2">
          {[...d.readings].reverse().map((r, i, arr) => {
            const prev = arr[i + 1]; const ph = readingPhotos(r.id);
            const by = r.created_by ? d.who[r.created_by] : r.source === 'kodllin' || r.kodllin_id ? 'Kodllin' : null;
            return <li key={r.id} className="rounded-2xl bg-white p-3 shadow-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                <span className="font-semibold">{when(r.taken_at)}{r.record_type === 'pre_process' && <span className="ml-2 text-xs font-normal text-slate-500">pre-process</span>}</span>
                <span className="text-xs text-slate-500">{by ?? 'unknown'}{r.device_id && d.dev[r.device_id] ? ` · ${d.dev[r.device_id]}` : ''}</span></div>
              <dl className="mt-2 grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                {shown.map(([k, label, unit]) => {
                  const v = num(r[k]); const p = prev ? num(prev[k]) : null; const changed = prev && v !== null && p !== null && v !== p;
                  return <div key={k} className={`rounded-lg px-2 py-1 ${changed ? 'bg-amber-50 ring-1 ring-inset ring-amber-300' : 'bg-slate-50'}`}>
                    <dt className="text-[11px] text-slate-500">{label}</dt>
                    <dd className="text-sm font-semibold tabular-nums">{v ?? '—'}{v !== null && unit ? <span className="text-[11px] font-normal text-slate-500"> {unit}</span> : null}
                      {changed && <span className="ml-1 text-[11px] font-semibold text-amber-800" aria-label={`was ${p}`}>{v! > p! ? '▲' : '▼'} {p}</span>}</dd></div>;
                })}
              </dl>
              {r.remark && <p className="mt-2 text-sm text-slate-700">{r.remark}</p>}
              {r.observation && <p className="mt-2 text-sm text-slate-700"><span className="text-slate-500">Observed:</span> “{r.observation}”</p>}
              {r.plan && <p className="mt-1 text-sm font-semibold text-slate-900">Plan: {plansText(r, r.taken_at)}</p>}
              {ph.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{ph.map((x) => <PhotoView key={x.id} src={urls[x.storage_path]} full={full[x.storage_path]} path={x.storage_path} lazy alt={`Reading photo ${when(x.taken_at)}`} className="h-16 w-16" />)}</div>}
            </li>;
          })}
        </ol>}
      </Section>

      {d && (d.photos.some((p) => p.entity_type === 'cycle')) && <Section title="Plotting and result photos">
        <div className="flex flex-wrap gap-2">{d.photos.filter((p) => p.entity_type === 'cycle').map((x) =>
          <div key={x.id} className="text-center"><PhotoView src={urls[x.storage_path]} full={full[x.storage_path]} path={x.storage_path} lazy alt={`${x.kind} photo`} className="h-20 w-20" /><span className="text-[11px] text-slate-500">{x.kind}</span></div>)}</div>
      </Section>}

      {growthRuns.length > 1 && <Section title="Growth rate, run by run">
        <ul className="space-y-1.5 rounded-2xl bg-white p-3 shadow-sm">{growthRuns.map((c) => (
          <li key={c.id} className="grid grid-cols-[7rem_1fr_3.5rem] items-center gap-2 text-xs">
            <span className="truncate">{c.run_no || c.kodllin_job_no || '—'} · c{c.cycle_no}</span>
            <span className="h-2.5 rounded-full bg-slate-100"><span className="block h-2.5 rounded-full bg-sky-600" style={{ width: `${(Number(c.avg_growth_rate) / maxRate) * 100}%` }} /></span>
            <span className="text-right tabular-nums">{Number(c.avg_growth_rate).toFixed(2)}</span></li>))}</ul>
        <p className="mt-1 text-xs text-slate-500">Average growth (µm per hour) of the last {growthRuns.length} finished cycles on {m.code}.</p>
      </Section>}

      {machinePh.length > 0 && <Section title={`Machine photos (${machinePh.length})`}>
        <div className="grid grid-cols-4 gap-2">{machinePh.map((x) =>
          <div key={x.id}><PhotoView src={urls[x.storage_path]} full={full[x.storage_path]} path={x.storage_path} lazy alt={`${x.kind} ${when(x.taken_at)}`} className="block aspect-square w-full" />
            <span className="block truncate text-[11px] text-slate-500">{x.kind.replace('_', ' ')} · {when(x.taken_at).split(',')[0]}</span></div>)}</div>
      </Section>}
    </div>);
}
