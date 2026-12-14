'use client';
/* eslint-disable @typescript-eslint/no-explicit-any -- rows straight from the database */
// Owner / admin machine page (owner 14-12-2026: "redesign the owner machine page"). The floor screen leads with the next job
// (add reading, end cycle …); the owner wants to see how the machine is running: the run at a glance, the parameters now and
// what changed, who took the readings and their photos, and how this run compares with earlier runs. The floor actions stay
// at the bottom for an admin who also works on the floor. Read only, through the same rules as Running data.
import { useEffect, useMemo, useState } from 'react';
import PhotoView from '@/components/PhotoView';
import { BatchName, Card, List, Row, Section } from '@/components/ui';
import { batchTag } from '@/lib/batchName';
import { type Floor, fmtHours, hoursSince, type Machine, STATE_LABEL } from '@/lib/floor';
import { photoLinks } from '@/lib/photos';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/lib/session';
import { FIELDS, Spark } from './RunningData';
import Overview, { StartTime, type View } from './Overview';
import { deskOf } from '@/lib/desk';

// the parameters the owner reads first, in this order; the rest are in Running data
const KEY = ['temp', 'moly_temp', 'power', 'm_torr', 'chamber', 'plenum', 'h2', 'ch4', 'ref_power', 'n2'];
const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v));
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const ago = (iso?: string | null) => (iso ? `${fmtHours(hoursSince(iso))} ago` : '—');
const label = (k: string) => FIELDS.find(([x]) => x === k)?.[1] ?? k;
const unit = (k: string) => FIELDS.find(([x]) => x === k)?.[2] ?? '';

export default function OwnerMachine({ m, go, onFloor }: { m: Machine; go: (v: View) => void; onFloor: () => void }) {
  const { can } = useSession();
  // the floor steps an admin may also do here; everything else is on the floor screen
  const actions: { label: string; sub?: string; view: View }[] = [];
  if (m.state === 'operational' && can('floor.reading')) actions.push({ label: 'Add reading', sub: 'Values pre-filled · photos inside', view: 'reading' });
  if (m.state === 'operational' && can('floor.end_cycle')) actions.push({ label: 'End cycle', sub: 'Heights, chocolate, result photo', view: 'end' });
  if (can('floor.photos')) actions.push({ label: 'Machine photos', sub: 'Take a photo of the machine', view: 'photos' });
  const [cyc, setCyc] = useState<any | null | undefined>(undefined);       // the running cycle, else the last one
  const [runs, setRuns] = useState<any[]>([]);
  const [rd, setRd] = useState<any[] | null>(null); const [who, setWho] = useState<Record<string, string>>({});
  const [ph, setPh] = useState<any[]>([]); const [urls, setUrls] = useState<Record<string, string>>({}); const [full, setFull] = useState<Record<string, string>>({});
  const [batch, setBatch] = useState<any | null>(null); const [recipe, setRecipe] = useState<string | null>(null);

  useEffect(() => {
    const sb = supabase();
    void sb.from('cycles').select('id, batch_id, cycle_no, run_no, kodllin_job_no, status, start_at, end_at, run_hours, avg_growth_rate, started_by_name, ended_by_name, output_weight, weight_entering')
      .eq('machine_id', m.id).is('deleted_at', null).order('start_at', { ascending: false, nullsFirst: false }).limit(12)
      .then(({ data }) => { const list = data ?? []; setRuns(list); setCyc(list.find((c) => c.status === 'running') ?? list[0] ?? null); });
  }, [m.id]);

  useEffect(() => {
    if (!cyc) return;
    void (async () => {
      const sb = supabase();
      const [{ data: r }, { data: b }, { data: cp }, { data: mp }] = await Promise.all([
        sb.from('readings').select('*').eq('cycle_id', cyc.id).is('deleted_at', null).order('taken_at'),
        sb.from('batches').select('batch_no, ident_run, total_pieces, total_weight, no_of_moly, moly_stacking_text, seed_size, seed_make, recipe_id').eq('id', cyc.batch_id).maybeSingle(),
        sb.from('photos').select('id, entity_id, entity_type, storage_path, kind, taken_at').eq('entity_type', 'cycle').eq('entity_id', cyc.id).is('deleted_at', null),
        sb.from('photos').select('id, entity_id, entity_type, storage_path, kind, taken_at').eq('entity_type', 'machine').eq('entity_id', m.id).is('deleted_at', null).order('taken_at', { ascending: false }).limit(8)]);
      const readings = r ?? []; const ids = readings.map((x: any) => x.id);
      const people = [...new Set(readings.map((x: any) => x.created_by).filter(Boolean))] as string[];
      const [{ data: rp }, { data: pp }, { data: rc }] = await Promise.all([
        ids.length ? sb.from('photos').select('id, entity_id, entity_type, storage_path, kind, taken_at').eq('entity_type', 'reading').in('entity_id', ids.slice(-40)).is('deleted_at', null) : Promise.resolve({ data: [] as any[] }),
        people.length ? sb.from('people').select('id, name').in('id', people) : Promise.resolve({ data: [] as any[] }),
        b?.recipe_id ? sb.from('recipes').select('name').eq('id', b.recipe_id).maybeSingle() : Promise.resolve({ data: null as any })]);
      setRd(readings); setBatch(b ?? null); setRecipe(rc?.name ?? null);
      setWho(Object.fromEntries((pp ?? []).map((p: any) => [p.id, p.name])));
      setPh([...(cp ?? []), ...(rp ?? []), ...(mp ?? [])]);
    })();
  }, [cyc, m.id]);

  useEffect(() => {
    const paths = [...new Set(ph.map((p) => p.storage_path))].filter((p) => !urls[p]);
    if (!paths.length) return;
    void photoLinks(paths).then((u) => setUrls((x) => ({ ...x, ...u })));
    void photoLinks(paths, 'original').then((u) => setFull((x) => ({ ...x, ...u })));
  }, [ph]); // eslint-disable-line react-hooks/exhaustive-deps

  const keys = useMemo(() => KEY.filter((k) => rd?.some((r) => num(r[k]) !== null)), [rd]);
  const last = rd?.at(-1); const prev = rd && rd.length > 1 ? rd[rd.length - 2] : null;
  const running = cyc?.status === 'running';
  const hours = running ? hoursSince(cyc?.start_at) : num(cyc?.run_hours) ?? (cyc?.start_at && cyc?.end_at ? (new Date(cyc.end_at).getTime() - new Date(cyc.start_at).getTime()) / 3_600_000 : null);
  const run = batchTag(m.batch, m.code)?.run ?? batch?.ident_run ?? cyc?.run_no ?? cyc?.kodllin_job_no ?? null;
  const done = runs.filter((c) => c.status !== 'running' && num(c.avg_growth_rate) !== null).slice(0, 10);
  const avgRate = done.length ? done.reduce((s, c) => s + Number(c.avg_growth_rate), 0) / done.length : null;
  const maxRate = Math.max(1, ...done.map((c) => Number(c.avg_growth_rate)));
  const readingPh = (id?: string) => ph.filter((p) => p.entity_type === 'reading' && p.entity_id === id);
  const runPh = ph.filter((p) => p.entity_type === 'cycle'); const machPh = ph.filter((p) => p.entity_type === 'machine');
  const lastGap = hoursSince(last?.taken_at);
  // readings are due every few hours: older than 6 h on a growing machine is worth the owner's eye
  const late = running && (lastGap === null || lastGap > 6);
  const changes = (r: any, p: any) => (p ? KEY.filter((k) => num(r[k]) !== null && num(p[k]) !== null && num(r[k]) !== num(p[k])) : []);

  return (
    <div className="space-y-5">
      {/* the run at a glance */}
      <Card>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            {run && <p className="mb-1 flex flex-wrap items-center gap-2"><span className="flex min-w-0 text-xl"><BatchName machine={m.code} run={run} asTitle /></span>
              {cyc && <span className="rounded-lg bg-slate-500/10 px-2.5 py-1 text-sm font-semibold leading-none text-slate-800">Cycle {cyc.cycle_no}</span>}</p>}
            <div className="text-sm text-slate-600">{running && m.cycle ? <div className="flex flex-wrap gap-1">Growing since <StartTime m={m} /></div> : running ? `Growing since ${when(cyc?.start_at)}` : m.state === 'down' ? `In maintenance${m.down_reason ? ` · ${m.down_reason}` : ''}`
              : cyc ? `${STATE_LABEL[m.state]} · last run ended ${when(cyc.end_at)}` : STATE_LABEL[m.state]}</div>
          </div>
          {runPh[0] && <PhotoView src={urls[runPh[0].storage_path]} full={full[runPh[0].storage_path]} alt={`${runPh[0].kind} photo ${m.code}`} className="h-16 w-16" />}
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-2">
          <Fig k={running ? 'Running' : 'Ran'} v={hours !== null && hours !== undefined ? `${Number(hours).toFixed(1)} h` : '—'} />
          <Fig k="Pieces" v={batch?.total_pieces ?? m.batch?.total_pieces ?? '—'} s={(() => { const w = num(cyc?.weight_entering) ?? num(batch?.total_weight); return w ? `${w.toFixed(2)} ct in` : undefined; })()} />
          <Fig k="Recipe" v={recipe ?? m.batch?.recipe ?? '—'} s={batch?.seed_size ? `seed ${batch.seed_size}${batch.seed_make ? ` · ${batch.seed_make}` : ''}` : undefined} />
          <Fig k="Moly" v={batch?.no_of_moly ?? '—'} s={batch?.moly_stacking_text ?? m.batch?.moly_stacking_text ?? undefined} />
          <Fig k="Last reading" v={last ? ago(last.taken_at) : 'none'} s={last ? (who[last.created_by] ?? (last.kodllin_id ? 'Kodllin' : undefined)) : undefined} tone={late ? 'amber' : undefined} />
          <Fig k="Growth, last 10 runs" v={avgRate !== null ? `${avgRate.toFixed(2)}` : '—'} s={avgRate !== null ? 'µm per hour, average' : 'no finished runs yet'} />
        </dl>
        {late && <p className="mt-3 rounded-lg bg-amber-50 p-2 text-sm text-amber-900" role="status">No reading for {last ? fmtHours(lastGap) : 'this run yet'}.</p>}
      </Card>

      {/* the parameters now, what changed since the reading before, and the line over the run */}
      {last && <Section title={running ? 'Parameters now' : 'Last parameters of the run'}
        action={<span className="text-xs text-slate-500">{when(last.taken_at)}{who[last.created_by] ? ` · ${who[last.created_by]}` : ''}</span>}>
        <ul className="grid grid-cols-2 gap-2">
          {keys.map((k) => {
            const v = num(last[k]); const p = prev ? num(prev[k]) : null; const changed = v !== null && p !== null && v !== p;
            const vals = (rd ?? []).map((r) => num(r[k])).filter((x): x is number => x !== null);
            return <li key={k} className={`surface p-3 ${changed ? 'ring-1 ring-inset ring-amber-300' : ''}`}>
              <div className="flex items-baseline justify-between gap-2"><span className="text-xs text-slate-600">{label(k)}</span>
                {changed && <span className="text-[11px] font-semibold text-amber-800" aria-label={`changed from ${p}`}>{v! > p! ? '▲' : '▼'} was {p}</span>}</div>
              <div className="text-xl font-semibold tabular-nums">{v ?? '—'}<span className="text-xs font-normal text-slate-500"> {unit(k)}</span></div>
              <Spark values={vals} /></li>;
          })}
        </ul>
        {readingPh(last.id).length > 0 && <div className="mt-2 flex flex-wrap gap-2">{readingPh(last.id).map((x) =>
          <PhotoView key={x.id} src={urls[x.storage_path]} full={full[x.storage_path]} alt={`Reading photo ${when(x.taken_at)}`} className="h-16 w-16" />)}</div>}
        {last.remark && <p className="mt-2 text-sm text-slate-700">“{last.remark}”</p>}
      </Section>}

      {/* who took the readings and what they changed */}
      {rd && rd.length > 0 && <Section title={`Readings this run (${rd.length})`}>
        <List>
          {rd.map((r, i) => ({ r, ch: changes(r, i > 0 ? rd[i - 1] : null) })).reverse().slice(0, 6).map(({ r, ch }) => {
            const n = readingPh(r.id).length;
            return <Row key={r.id} onClick={() => go('running')} title={<span className="tabular-nums">{when(r.taken_at)}</span>}
              sub={ch.length ? ch.slice(0, 3).map((k) => `${label(k)} ${num(r[k])}`).join(' · ') + (ch.length > 3 ? ` · +${ch.length - 3} more` : '') : 'no change'}
              right={<span className="text-right text-xs text-slate-600">{who[r.created_by] ?? (r.kodllin_id ? 'Kodllin' : '—')}{n ? <span className="block">📷 {n}</span> : null}</span>} />;
          })}
          <Row onClick={() => go('running')} title="All readings, photos and trends" sub="Every value, what changed, earlier runs" />
        </List>
      </Section>}

      {/* this machine, run by run */}
      {done.length > 1 && <Section title="Growth rate, run by run">
        <ul className="surface space-y-1.5 p-3">{done.map((c) => (
          <li key={c.id} className="grid grid-cols-[6.5rem_1fr_3rem] items-center gap-2 text-xs">
            <span className="truncate">{c.run_no || c.kodllin_job_no || '—'} · c{c.cycle_no}</span>
            <span className="h-2.5 rounded-full bg-slate-500/15"><span className="block h-2.5 rounded-full bg-sky-600" style={{ width: `${(Number(c.avg_growth_rate) / maxRate) * 100}%` }} /></span>
            <span className="text-right tabular-nums">{Number(c.avg_growth_rate).toFixed(2)}</span></li>))}</ul>
        <p className="mt-1 text-xs text-slate-600">µm per hour, newest first.</p>
      </Section>}

      {machPh.length > 0 && <Section title="Machine photos" action={<button type="button" onClick={() => go('running')} className="text-sm font-semibold text-sky-700">All</button>}>
        <div className="grid grid-cols-4 gap-2">{machPh.slice(0, 8).map((x) =>
          <PhotoView key={x.id} src={urls[x.storage_path]} full={full[x.storage_path]} alt={`${x.kind} ${when(x.taken_at)}`} className="block aspect-square w-full" />)}</div>
      </Section>}

      {<Section title="Work on this machine">
        <List>{actions.map((a) => <Row key={a.label} onClick={() => go(a.view)} title={a.label} sub={a.sub} />)}
          {m.batch?.batch_no && <Row href={`/result?q=${encodeURIComponent(m.batch.batch_no)}`} title="Result sheet" sub="Growth, weights and heights per run" />}
          <Row href={`/maintenance?machine=${m.code}`} title="Maintenance history" sub="Parts & serial numbers, hours, repairs" />
          <Row onClick={onFloor} title="Floor screen" sub="Cleaning, maintenance, recipe change and every floor step" /></List>
      </Section>}
      {!!m.pending && <p className="rounded-lg bg-sky-50 p-2 text-xs text-sky-900">{m.pending} entr{m.pending > 1 ? 'ies' : 'y'} on this phone not synced yet.</p>}
    </div>);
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
