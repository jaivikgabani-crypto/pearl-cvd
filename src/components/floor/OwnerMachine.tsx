'use client';
/* eslint-disable @typescript-eslint/no-explicit-any -- rows straight from the database */
// Owner / admin machine page (owner 14-12-2026: "redesign the owner machine page"; then "study how CVD diamond is grown … what analysis
// the owner should see to have a complete picture": verdict, load, growth estimate, piece health, process vs usual, events, logging, record). The floor screen leads with the next job
// (add reading, end cycle …); the owner wants to see how the machine is running: the run at a glance, the parameters now and
// what changed, who took the readings and their photos, and how this run compares with earlier runs. The floor actions stay
// at the bottom for an admin who also works on the floor. Read only, through the same rules as Running data.
import { useEffect, useMemo, useState } from 'react';
import ActIcon from '@/components/ActIcon';
import PhotoView from '@/components/PhotoView';
import { BatchName, Card, List, Row, Section } from '@/components/ui';
import { batchTag } from '@/lib/batchName';
import { type Floor, type Machine, STATE_LABEL } from '@/lib/floor';
import { photoLinks } from '@/lib/photos';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/lib/session';
import { Spark } from './RunningData';
import { ch4Pct, fmtN, ISSUES, logging, machineEvents, num, planText, reportAsReading, PARAMS, paramRows, pieceHealth, projection, type Reading, remarkIssues, rpPct, verdict } from '@/lib/runInsight';
import Overview, { StartTime, type View } from './Overview';
import { deskOf } from '@/lib/desk';

const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const day = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' }) : '—');
const avg = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x !== null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const LEVEL = { good: { t: 'Growing normally', c: 'bg-emerald-500/10 text-emerald-800', d: 'bg-emerald-500' },
  watch: { t: 'Needs a look', c: 'bg-amber-400/15 text-amber-900', d: 'bg-amber-500' },
  problem: { t: 'Problem', c: 'bg-red-500/10 text-red-800', d: 'bg-red-500' } } as const;

export default function OwnerMachine({ m, go, onFloor }: { m: Machine; go: (v: View) => void; onFloor: () => void }) {
  const { can } = useSession();
  // the floor steps an admin may also do here; everything else is on the floor screen
  const actions: { label: string; sub?: string; view: View; ic?: string }[] = [];
  const shut = m.state === 'operational' && !!m.cycle?.shutdown_at;
  if (shut && can('floor.end_cycle')) actions.push({ label: 'Enter the result', sub: 'Chamber open · height of each piece, result photos', view: 'end', ic: 'result' });
  if (m.state === 'operational' && !shut && can('floor.reading')) actions.push({ label: 'Add reading', sub: 'Values pre-filled · photos inside', view: 'reading', ic: 'reading' });
  if (m.state === 'operational' && !shut && can('floor.reading')) actions.push({ label: 'Report a defect', sub: 'Dots, inclusion, cloud, crack, over heat …', view: 'defect', ic: 'defect' });
  if (m.state === 'operational' && !shut && can('floor.end_cycle')) actions.push({ label: 'Shut down', sub: 'Step 1 of End cycle · time, reason, photo', view: 'end', ic: 'end' });
  if (can('floor.photos')) actions.push({ label: 'Machine photos', sub: 'Take a photo of the machine', view: 'photos', ic: 'photos' });
  const [cyc, setCyc] = useState<any | null | undefined>(undefined);       // the running cycle, else the last one
  const [runs, setRuns] = useState<any[]>([]); const [reasons, setReasons] = useState<Record<string, string>>({});
  const [rd, setRd] = useState<Reading[] | null>(null); const [reps, setReps] = useState<Reading[]>([]); const [hist, setHist] = useState<Reading[]>([]); const [who, setWho] = useState<Record<string, string>>({});
  const [ph, setPh] = useState<any[]>([]); const [urls, setUrls] = useState<Record<string, string>>({}); const [full, setFull] = useState<Record<string, string>>({});
  const [batch, setBatch] = useState<any | null>(null); const [recipe, setRecipe] = useState<string | null>(null);
  const [cells, setCells] = useState<{ n: number; inMachine: number; startH: number | null } | null>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    const sb = supabase();
    void sb.from('cycles').select('id, batch_id, cycle_no, run_no, kodllin_job_no, status, start_at, end_at, run_hours, avg_growth_rate, net_height, end_reason_id, avg_batch_height, started_by_name, weight_entering, output_weight')
      .eq('machine_id', m.id).is('deleted_at', null).order('start_at', { ascending: false, nullsFirst: false }).limit(21)
      .then(async ({ data }) => {
        const list = data ?? []; setRuns(list); setNow(Date.now()); setCyc(list.find((c) => c.status === 'running') ?? list[0] ?? null);
        const ids = [...new Set(list.map((c) => c.end_reason_id).filter(Boolean))] as string[];
        if (ids.length) { const { data: cr } = await sb.from('closure_reasons').select('id, name').in('id', ids); setReasons(Object.fromEntries((cr ?? []).map((x: any) => [x.id, x.name]))); }
      });
  }, [m.id]);

  useEffect(() => {
    if (!cyc) return;
    void (async () => {
      const sb = supabase();
      const past = runs.filter((c) => c.id !== cyc.id && c.status !== 'running').slice(0, 10).map((c) => c.id);
      const [{ data: r }, { data: dr }, { data: b }, { data: cp }, { data: mp }, { data: hr }, { data: ch }, { data: bc }] = await Promise.all([
        sb.from('readings').select('*').eq('cycle_id', cyc.id).is('deleted_at', null).order('taken_at'),
        sb.from('defect_reports').select('id, at, defects, cells, defect_cells, events, note, plan, plan_hours, person_id').eq('cycle_id', cyc.id).is('deleted_at', null).order('at'),
        sb.from('batches').select('batch_no, ident_run, total_pieces, total_weight, no_of_moly, moly_stacking_text, seed_size, seed_make, holder_size, deposition_area_pct, recipe_id, loaded_at').eq('id', cyc.batch_id).maybeSingle(),
        sb.from('photos').select('id, entity_id, entity_type, storage_path, kind, taken_at').eq('entity_type', 'cycle').eq('entity_id', cyc.id).is('deleted_at', null),
        sb.from('photos').select('id, entity_id, entity_type, storage_path, kind, taken_at').eq('entity_type', 'machine').eq('entity_id', m.id).is('deleted_at', null).order('taken_at', { ascending: false }).limit(8),
        past.length ? sb.from('readings').select('id, taken_at, temp, moly_temp, power, ref_power, chamber, plenum, m_torr, h2, ch4, n2, o2, ar').in('cycle_id', past).is('deleted_at', null).limit(3000) : Promise.resolve({ data: [] as any[] }),
        sb.from('cycle_cell_heights').select('start_height').eq('cycle_id', cyc.id),
        sb.from('batch_cells').select('start_height, released_at').eq('batch_id', cyc.batch_id).is('deleted_at', null)]);
      const readings = (r ?? []) as Reading[]; const ids = readings.map((x) => x.id);
      const reports = (dr ?? []).map((x: any) => ({ ...reportAsReading(x), cells: x.cells, defect_cells: x.defect_cells })) as Reading[];
      const people = [...new Set([...readings, ...reports].map((x) => x.created_by).filter(Boolean))] as string[];
      const [{ data: rp }, { data: pp }, { data: rc }] = await Promise.all([
        ids.length || reports.length ? sb.from('photos').select('id, entity_id, entity_type, storage_path, kind, taken_at').in('entity_type', ['reading', 'defect_report']).in('entity_id', [...ids.slice(-60), ...reports.map((x) => x.id)]).is('deleted_at', null) : Promise.resolve({ data: [] as any[] }),
        people.length ? sb.from('people').select('id, name').in('id', people) : Promise.resolve({ data: [] as any[] }),
        b?.recipe_id ? sb.from('recipes').select('name').eq('id', b.recipe_id).maybeSingle() : Promise.resolve({ data: null as any })]);
      const all = bc ?? [];
      setCells({ n: all.length, inMachine: all.filter((x: any) => !x.released_at).length,
        startH: avg((ch ?? []).map((x: any) => num(x.start_height))) ?? avg(all.map((x: any) => num(x.start_height))) });
      setRd(readings); setReps(reports); setHist((hr ?? []) as Reading[]); setBatch(b ?? null); setRecipe(rc?.name ?? null);
      setWho(Object.fromEntries((pp ?? []).map((p: any) => [p.id, p.name])));
      setPh([...(cp ?? []), ...(rp ?? []), ...(mp ?? [])]);
    })();
  }, [cyc, runs, m.id]);

  useEffect(() => {
    const paths = [...new Set(ph.map((p) => p.storage_path))].filter((p) => !urls[p]);
    if (!paths.length) return;
    void photoLinks(paths).then((u) => setUrls((x) => ({ ...x, ...u })));
    void photoLinks(paths, 'original').then((u) => setFull((x) => ({ ...x, ...u })));
  }, [ph]); // eslint-disable-line react-hooks/exhaustive-deps

  const running = cyc?.status === 'running';
  const run = batchTag(m.batch, m.code)?.run ?? batch?.ident_run ?? cyc?.run_no ?? cyc?.kodllin_job_no ?? null;
  const done = runs.filter((c) => c.id !== cyc?.id && c.status !== 'running').slice(0, 10);
  const a = useMemo(() => {
    if (!rd || !cyc || !now) return null;
    const endMs = running ? now : cyc.end_at ? new Date(cyc.end_at).getTime() : now;
    const hours = cyc.start_at ? (endMs - new Date(cyc.start_at).getTime()) / 3_600_000 : num(cyc.run_hours);
    const rows = paramRows(rd, hist); const both = [...rd, ...reps].sort((x, y) => x.taken_at.localeCompare(y.taken_at)); const health = pieceHealth(both); const log = logging(rd, cyc.start_at, endMs);
    const last = rd.at(-1) ?? null; const lastGapH = last ? (endMs - new Date(last.taken_at).getTime()) / 3_600_000 : null;
    const pr = projection({ hours, startIso: cyc.start_at, startHeight: cells?.startH ?? num(cyc.avg_batch_height),
      pastHours: done.map((c) => num(c.run_hours)).filter((x): x is number => x !== null && x > 0),
      pastRates: done.map((c) => num(c.avg_growth_rate)).filter((x): x is number => x !== null && x > 0) });
    const events = machineEvents(both);
    const planned = [...both].reverse().find((x) => x.plan) ?? null;
    return { hours, rows, health, log, last, lastGapH, pr, events, both, planned, v: verdict({ running, lastGapH, rows, health, rp: rpPct(last), events }) };
  }, [rd, reps, hist, cyc, cells, done, running, now]);
  const readingPh = (id?: string) => ph.filter((p) => (p.entity_type === 'reading' || p.entity_type === 'defect_report') && p.entity_id === id);
  const runPh = ph.filter((p) => p.entity_type === 'cycle'); const machPh = ph.filter((p) => p.entity_type === 'machine');
  const PK = PARAMS.map((p) => p.key);
  const lab = (k: string) => PARAMS.find((p) => p.key === k)?.label ?? k;
  const diff = (r: Reading, p: Reading | null) => (p ? PK.filter((k) => num(r[k]) !== null && num(p[k]) !== null && num(r[k]) !== num(p[k])) : []);
  const tally = Object.entries(done.reduce<Record<string, number>>((t, c) => { const k = reasons[c.end_reason_id] ?? 'Not written'; t[k] = (t[k] ?? 0) + 1; return t; }, {})).sort((x, y) => y[1] - x[1]);
  const maxRate = Math.max(1, ...done.map((c) => num(c.avg_growth_rate) ?? 0));
  const loggers = rd ? Object.entries(rd.reduce<Record<string, number>>((t, r) => { const k = (r.created_by && who[r.created_by]) || (r.kodllin_id ? 'Kodllin' : 'Unknown'); t[k] = (t[k] ?? 0) + 1; return t; }, {})).sort((x, y) => y[1] - x[1]) : [];
  const L = a ? LEVEL[a.v.level] : null;
  // owner 14-12-2026: photos grouped (result, plotting, each reading, each defect report, the machine) with the time and who took them
  const photoGroups: PhotoGroup[] = [
    ...(['result', 'plotting'] as const).map((k) => ({ key: `cycle-${k}`, title: k === 'result' ? 'Result' : 'Plotting', sub: '', photos: runPh.filter((x) => x.kind === k) })),
    { key: 'cycle-other', title: 'Run', sub: '', photos: runPh.filter((x) => x.kind !== 'result' && x.kind !== 'plotting') },
    ...(a?.both ?? []).slice().reverse().map((r) => ({ key: r.id, title: r.report ? 'Defect report' : 'Reading', tone: r.report ? 'red' as const : undefined,
      sub: `${when(r.taken_at)} · ${(r.created_by && who[r.created_by]) || (r.kodllin_id ? 'Kodllin' : '—')}`, photos: readingPh(r.id) })),
    { key: 'machine', title: 'Machine', sub: '', photos: machPh },
  ].filter((g) => g.photos.length);

  const [tab, setTab] = useState<Tab>('summary');
  const photoCount = ph.length;

  return (
    <div className="space-y-4">
      {/* 1. the verdict: is the run healthy, and where is it in its life */}
      <Card>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            {run && <p className="mb-1 flex flex-wrap items-center gap-2"><span className="flex min-w-0 text-xl"><BatchName machine={m.code} run={run} asTitle /></span>
              {cyc && <span className="rounded-lg bg-slate-500/10 px-2.5 py-1 text-sm font-semibold leading-none text-slate-800">Cycle {cyc.cycle_no}</span>}</p>}
            <div className="text-sm text-slate-600">{running && m.cycle?.shutdown_at ? <span className="font-semibold text-amber-800">Shut down {when(m.cycle.shutdown_at)} · waiting for result</span> : running && m.cycle ? <div className="flex flex-wrap gap-1">Growing since <StartTime m={m} /></div> : running ? `Growing since ${when(cyc?.start_at)}` : m.state === 'down' ? `In maintenance${m.down_reason ? ` · ${m.down_reason}` : ''}`
              : cyc ? `${STATE_LABEL[m.state]} · last run ended ${when(cyc.end_at)}` : STATE_LABEL[m.state]}</div>
          </div>
          {runPh[0] && <PhotoView src={urls[runPh[0].storage_path]} full={full[runPh[0].storage_path]} alt={`${runPh[0].kind} photo ${m.code}`} className="h-16 w-16" />}
        </div>
        {running && a && L && <div className={`mt-3 rounded-xl p-3 ${L.c}`} role="status">
          <p className="flex items-center gap-2 font-semibold"><span className={`h-2.5 w-2.5 rounded-full ${L.d}`} aria-hidden />{L.t}</p>
          <ul className="mt-1 space-y-0.5 text-sm">{a.v.reasons.slice(0, 5).map((x) => <li key={x}>{x}</li>)}</ul></div>}
        {running && a?.planned && <p className="mt-2 rounded-xl bg-sky-500/10 p-3 text-sm text-sky-900"><b>Floor plan:</b> {planText(a.planned.plan as string, a.planned.plan_hours, a.planned.taken_at)}
          <span className="block text-xs">written {when(a.planned.taken_at)}{a.planned.created_by && who[a.planned.created_by] ? ` by ${who[a.planned.created_by]}` : ''}</span></p>}
        {a && a.hours !== null && <div className="mt-3">
          <div className="flex items-baseline justify-between text-sm"><span className="font-semibold tabular-nums">{running ? 'Hour' : 'Ran'} {Math.round(a.hours)}{a.pr.typical ? ` of about ${Math.round(a.pr.typical)}` : ' h'}</span>
            {running && a.pr.endAt && <span className="text-slate-600">usual end ~{day(a.pr.endAt)}</span>}</div>
          {a.pr.pct !== null && <div className="mt-1 h-2 rounded-full bg-slate-500/15"><div className="h-2 rounded-full bg-sky-600" style={{ width: `${a.pr.pct}%` }} /></div>}
          {a.pr.typical && <p className="mt-1 text-xs text-slate-600">Usual run length on {m.code}: middle of its last {done.filter((c) => num(c.run_hours)).length} runs.</p>}
        </div>}
      </Card>


      {/* owner 14-12-2026: "organise it": one tab at a time instead of everything on one long page */}
      <div role="tablist" aria-label="Run page" className="sticky top-0 z-10 -mx-1 grid grid-cols-4 gap-1 rounded-2xl bg-slate-100 p-1 shadow-sm ring-1 ring-slate-900/5">
        {TABS.map((t) => <button key={t.k} role="tab" type="button" aria-selected={tab === t.k} onClick={() => setTab(t.k)}
          className={`min-h-11 rounded-xl px-1 text-sm font-semibold ${tab === t.k ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-900/10' : 'text-slate-600'}`}>
          {t.label}{t.k === 'readings' && rd ? <span className="block text-[11px] font-normal">{rd.length + reps.length}</span> : t.k === 'photos' ? <span className="block text-[11px] font-normal">{photoCount}</span> : null}</button>)}
      </div>

      {tab === 'summary' && <div role="tabpanel" aria-label="Summary" className="space-y-5">
      {/* 4. piece health, from what the operators write (dots, inclusion, crack, pieces moved, overheating) */}
      {a && <Section title="Piece health and machine events">
        {a.health.length ? <ul className="surface divide-y divide-slate-500/10">{a.health.map((h) => {
          const bad = h.serious;
          return <li key={h.key} className="flex items-center justify-between gap-2 p-3">
            <div><p className={`font-semibold ${bad ? 'text-red-800' : ''}`}>{h.label}</p><p className="text-xs text-slate-600">first seen at hour {cyc?.start_at ? Math.max(0, Math.round((new Date(h.firstAt).getTime() - new Date(cyc.start_at).getTime()) / 3_600_000)) : '—'} · written {h.times}× · last {when(h.at)}</p></div>
            <p className="text-right tabular-nums"><span className="text-lg font-semibold">{h.last ?? '?'}</span><span className="text-xs text-slate-600"> pcs</span>
              {h.growing && <span className="block text-xs font-semibold text-amber-800">was {h.first}</span>}</p></li>; })}</ul>
          : <p className="surface p-3 text-sm text-slate-700">No dots, inclusions, cloud, cracks or moved pieces written in this run.</p>}
        {a.events.length > 0 && <ul className="surface mt-2 divide-y divide-slate-500/10">{a.events.slice(0, 6).map((e, i) =>
          <li key={i} className="flex justify-between gap-2 p-3 text-sm"><span className="font-semibold text-amber-800">{e.label}</span><span className="text-xs text-slate-600">{when(e.at)}{e.by && who[e.by] ? ` · ${who[e.by]}` : ''}</span></li>)}</ul>}
      </Section>}

      {/* 2. what is in the machine */}
      <Section title="The load">
        <dl className="surface grid grid-cols-2 gap-2 p-3">
          <Fig k="Pieces in machine" v={cells?.n ? cells.inMachine : batch?.total_pieces ?? '—'} s={cells?.n && cells.inMachine !== cells.n ? `${cells.n - cells.inMachine} taken out of ${cells.n}` : undefined} />
          <Fig k="Carats in" v={(() => { const w = num(cyc?.weight_entering) ?? num(batch?.total_weight); return w ? `${w.toFixed(2)} ct` : '—'; })()} s={cells?.n && (num(cyc?.weight_entering) ?? num(batch?.total_weight)) ? `${((num(cyc?.weight_entering) ?? num(batch?.total_weight))! / (cells.inMachine || cells.n)).toFixed(3)} ct a piece` : undefined} />
          <Fig k="Start height" v={(() => { const h = cells?.startH ?? num(cyc?.avg_batch_height); return h !== null ? `${h.toFixed(2)} mm` : '—'; })()} s="average of the pieces" />
          <Fig k="Seed" v={batch?.seed_size ? `${batch.seed_size} mm` : '—'} s={batch?.seed_make ?? undefined} />
          <Fig k="Recipe" v={recipe ?? m.batch?.recipe ?? '—'} s={cyc?.cycle_no > 1 ? `regrowth no. ${cyc.cycle_no - 1}` : 'first growth'} />
          <Fig k="Moly" v={batch?.no_of_moly ?? '—'} s={[batch?.moly_stacking_text, batch?.holder_size ? `holder ${batch.holder_size}` : null, batch?.deposition_area_pct ? `area ${batch.deposition_area_pct}%` : null].filter(Boolean).join(' · ') || undefined} />
        </dl>
      </Section>

      {<Section title="Work on this machine">
        <List>{actions.map((x) => <Row key={x.label} onClick={() => go(x.view)} lead={<ActIcon k={x.ic ?? 'floor'} />} title={x.label} sub={x.sub} />)}
          {m.batch?.batch_no && <Row href={`/result?q=${encodeURIComponent(m.batch.batch_no)}`} lead={<ActIcon k="result" />} title="Result sheet" sub="Growth, weights and heights per run" />}
          <Row href={`/maintenance?machine=${m.code}`} lead={<ActIcon k="history" />} title="Maintenance history" sub="Parts & serial numbers, hours, repairs" />
          <Row onClick={onFloor} lead={<ActIcon k="floor" />} title="Floor screen" sub="Cleaning, maintenance, recipe change and every floor step" /></List>
      </Section>}
      </div>}

      {tab === 'readings' && <div role="tabpanel" aria-label="Readings" className="space-y-5">
      {/* 7. how well the run is being watched */}
      {a && running && <Section title="Logging">
        <div className="surface space-y-1 p-3 text-sm">
          <p><b className="tabular-nums">{a.log.count}</b> readings in {Math.round(a.log.hours)} h{a.log.every ? ` · one every ${a.log.every.toFixed(1)} h` : ''}</p>
          <p className={a.log.longestGapH > 6 ? 'text-amber-800' : ''}>Longest gap {a.log.longestGapH.toFixed(1)} h{a.log.gapFrom ? ` (from ${when(a.log.gapFrom)})` : ''}</p>
          {a.log.missing.length > 0 && <p className="text-amber-800">Never written: {a.log.missing.join(', ')}</p>}
          {/* owner 14-12-2026: a good reading has 3 photos and an observation */}
          {rd && rd.length > 0 && (() => { const ph3 = rd.filter((r) => readingPh(r.id).length >= 3).length, ob = rd.filter((r) => r.observation).length;
            return <p className={ph3 < rd.length || ob < rd.length ? 'text-amber-800' : ''}>With 3 photos: {ph3} of {rd.length} · with an observation: {ob} of {rd.length}</p>; })()}
          {loggers.length > 0 && <p className="text-slate-600">{loggers.map(([n, c]) => `${n} ${c}`).join(' · ')}</p>}
        </div>
      </Section>}

      {/* 6. what happened in the run: changes, remarks, gaps, who */}
      {a && a.both.length > 0 && <Section title="Readings and reports" action={<span className="text-xs text-slate-600">newest first</span>}>
        <List>
          {(() => { let prev: Reading | null = null; let prevAt: string | null = null;
            return a.both.map((r) => { const isRep = !!r.report; const p = isRep ? null : prev; const gap = prevAt ? (new Date(r.taken_at).getTime() - new Date(prevAt).getTime()) / 3_600_000 : 0;
              if (!isRep) prev = r; prevAt = r.taken_at; return { r, isRep, ch: isRep ? [] : diff(r, p), gap, p }; }); })()
            .reverse().map(({ r, isRep, ch, gap, p }) => {
              const n = readingPh(r.id).length; const iss = remarkIssues(r.remark);
              const tone = iss.some((x) => ISSUES.find((i) => i.key === x.key)?.serious) ? 'font-semibold text-red-800' : iss.length ? 'text-amber-800' : '';
              return <Row key={r.id} onClick={() => go('running')} wrap
                title={<span className="tabular-nums">{isRep && <span className="mr-2 rounded bg-red-500/10 px-1.5 py-0.5 text-xs font-semibold text-red-800">Defect report</span>}{when(r.taken_at)}{gap > 6 && !isRep ? <span className="ml-2 text-xs font-semibold text-amber-800">{Math.round(gap)} h gap before</span> : null}</span>}
                sub={<>{!isRep && (ch.length ? ch.map((k) => `${lab(k)} ${fmtN(num(p![k])!)} → ${fmtN(num(r[k])!)}`).join(' · ') : 'no change')}
                  {r.remark ? <span className={`block ${tone}`}>“{r.remark}”</span> : null}
                  {isRep && r.defect_cells && Object.keys(r.defect_cells as object).length ? Object.entries(r.defect_cells as Record<string, number[]>).map(([k, c]) =>
                    <span key={k} className="block">{ISSUES.find((i) => i.key === k)?.label ?? k}: pieces {c.join(', ')}</span>)
                    : isRep && Array.isArray(r.cells) && (r.cells as number[]).length > 0 ? <span className="block">Pieces: {(r.cells as number[]).join(', ')}</span> : null}
                  {r.observation ? <span className="block">Observed: “{String(r.observation)}”</span> : null}
                  {r.plan ? <span className="block font-semibold text-sky-800">Plan: {planText(r.plan as string, r.plan_hours, r.taken_at)}</span> : null}</>}
                right={<span className="text-right text-xs text-slate-600">{(r.created_by && who[r.created_by]) || (r.kodllin_id ? 'Kodllin' : '—')}{n ? <span className="block">📷 {n}</span> : null}</span>} />;
            })}
          <Row onClick={() => go('running')} title="All readings, photos and trends" sub={`${rd?.length ?? 0} readings${reps.length ? ` · ${reps.length} defect report${reps.length > 1 ? 's' : ''}` : ''} in this run`} />
        </List>
      </Section>}

      </div>}

      {tab === 'performance' && <div role="tabpanel" aria-label="Performance" className="space-y-5">
      {/* 3. growth: an estimate from this machine's own past runs; the real heights come at End cycle */}
      {a && a.pr.rate !== null && <Section title="Growth estimate">
        <dl className="surface grid grid-cols-3 gap-2 p-3">
          <Fig k="Grown so far" v={a.pr.grown !== null ? `${a.pr.grown.toFixed(2)} mm` : '—'} />
          <Fig k="Height now" v={a.pr.heightNow !== null ? `${a.pr.heightNow.toFixed(2)} mm` : '—'} />
          <Fig k="At usual end" v={a.pr.heightEnd !== null ? `${a.pr.heightEnd.toFixed(2)} mm` : '—'} />
        </dl>
        <p className="mt-1 px-1 text-xs text-slate-600">At {m.code}&apos;s usual {a.pr.rate.toFixed(1)} µm an hour. An estimate: the real heights are measured at End cycle.</p>
      </Section>}

      {/* 5. the process: now, the range in this run, and this machine's usual range */}
      {a && a.rows.length > 0 && <Section title="Process" action={a.last && <span className="text-xs text-slate-600">{when(a.last.taken_at)}</span>}>
        <ul className="surface divide-y divide-slate-500/10">
          {a.rows.map((r) => <li key={r.key} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 p-3">
            <div className="min-w-0"><p className="text-xs text-slate-600">{r.label}</p>
              <p className={`text-xl font-semibold tabular-nums ${r.out ? 'text-amber-800' : ''}`}>{r.now !== null ? fmtN(r.now) : '—'}<span className="text-xs font-normal text-slate-600"> {r.unit}</span>
                {r.out && <span className="ml-1 text-xs font-semibold">{r.out === 'high' ? '▲ above usual' : '▼ below usual'}</span>}</p>
              <p className="text-xs text-slate-600">this run {r.lo !== null && r.hi !== null ? (r.lo === r.hi ? 'steady' : `${fmtN(r.lo)}–${fmtN(r.hi)}`) : '—'}{r.changes ? ` · changed ${r.changes}×` : ''}{r.band ? ` · usual ${fmtN(r.band.lo)}–${fmtN(r.band.hi)}` : ''}</p></div>
            <Spark values={r.series} /></li>)}
        </ul>
        {(ch4Pct(a.last) !== null || rpPct(a.last) !== null) && <p className="mt-1 px-1 text-xs text-slate-600">
          {ch4Pct(a.last) !== null && `CH4 is ${ch4Pct(a.last)!.toFixed(1)}% of H2. `}{rpPct(a.last) !== null && `Reflected power is ${rpPct(a.last)!.toFixed(1)}% of power.`}</p>}
      </Section>}

      {/* 8. this machine's record: growth, length and how its runs ended */}
      {done.length > 0 && <Section title={`${m.code}: last ${done.length} runs`}>
        <div className="surface p-3">
          <ul className="space-y-1.5">{done.map((c) => <li key={c.id} className="grid grid-cols-[5.5rem_1fr_2.75rem] items-center gap-2 text-xs">
            <span className="truncate">{c.run_no || c.kodllin_job_no || day(c.start_at)} · c{c.cycle_no}</span>
            <span className="min-w-0"><span className="block h-2.5 rounded-full bg-slate-500/15"><span className="block h-2.5 rounded-full bg-sky-600" style={{ width: `${((num(c.avg_growth_rate) ?? 0) / maxRate) * 100}%` }} /></span>
              <span className="block truncate text-slate-600">{num(c.run_hours) ? `${Math.round(num(c.run_hours)!)} h` : '— h'} · {reasons[c.end_reason_id] ?? 'end reason not written'}</span></span>
            <span className="text-right tabular-nums">{num(c.avg_growth_rate) !== null ? Number(c.avg_growth_rate).toFixed(1) : '—'}</span></li>)}</ul>
          <p className="mt-2 text-xs text-slate-600">Bars: growth µm an hour, newest first.</p>
          <p className="mt-2 text-sm"><b>How they ended:</b> {tally.map(([k, n]) => `${k} ${n}`).join(' · ')}</p>
        </div>
      </Section>}

      </div>}

      {tab === 'photos' && <div role="tabpanel" aria-label="Photos" className="space-y-5">
        <RunPhotos groups={photoGroups} urls={urls} full={full} code={m.code} />
      </div>}

      {!!m.pending && <p className="rounded-lg bg-sky-50 p-2 text-xs text-sky-900">{m.pending} entr{m.pending > 1 ? 'ies' : 'y'} on this phone not synced yet.</p>}
    </div>);
}

type Tab = 'summary' | 'readings' | 'performance' | 'photos';
const TABS: { k: Tab; label: string }[] = [{ k: 'summary', label: 'Summary' }, { k: 'readings', label: 'Readings' }, { k: 'performance', label: 'Performance' }, { k: 'photos', label: 'Photos' }];
type PhotoGroup = { key: string; title: string; sub: string; tone?: 'red'; photos: any[] };

function RunPhotos({ groups, urls, full, code }: { groups: PhotoGroup[]; urls: Record<string, string>; full: Record<string, string>; code: string }) {
  if (!groups.length) return <p className="surface p-3 text-sm text-slate-700">No photos in this run yet.</p>;
  return <>{groups.map((g) => <section key={g.key} aria-label={`${g.title} photos`} className="surface space-y-2 p-3">
    <p className="flex flex-wrap items-baseline justify-between gap-x-2">
      <span className={`font-semibold ${g.tone === 'red' ? 'text-red-800' : ''}`}>{g.title} <span className="text-xs font-normal text-slate-600">· {g.photos.length}</span></span>
      <span className="text-xs text-slate-600">{g.sub || when(g.photos[0]?.taken_at)}</span></p>
    <div className="grid grid-cols-3 gap-2">{g.photos.map((x) =>
      <figure key={x.id}><PhotoView src={urls[x.storage_path]} full={full[x.storage_path]} alt={`${code} ${g.title} ${when(x.taken_at)}`} className="block aspect-square w-full" />
        {!g.sub && <figcaption className="mt-0.5 text-[11px] text-slate-600 tabular-nums">{when(x.taken_at)}</figcaption>}</figure>)}</div>
  </section>)}</>;
}

function Fig({ k, v, s, tone }: { k: string; v: React.ReactNode; s?: string; tone?: 'amber' }) {
  return <div className="rounded-xl bg-slate-500/5 px-3 py-2">
    <dt className="text-xs text-slate-600">{k}</dt>
    <dd className={`text-lg font-semibold leading-tight tabular-nums ${tone === 'amber' ? 'text-amber-700' : ''}`}>{v}</dd>
    {s && <dd className="truncate text-xs text-slate-600">{s}</dd>}</div>;
}

/** the machine page's first screen: the owner and admin desks get the running view, the floor gets the next job (owner 14-12-2026) */
export function MachineHome({ m, floor, go }: { m: Machine; floor: Floor; go: (v: View) => void }) {
  const { person, boot } = useSession(); const [floorScreen, setFloorScreen] = useState(false);
  const owner = ['owner', 'admin'].includes(deskOf(person, boot));
  return owner && !floorScreen ? <OwnerMachine m={m} go={go} onFloor={() => setFloorScreen(true)} /> : <Overview m={m} floor={floor} go={go} />;
}
