'use client';
// Owner insights (owner 09-12-2026): the numbers read for the owner — what changed against the period before, where
// machine time goes, what is stuck, laser loss, and who did what. Data: owner_insights RPC; words: src/lib/insights.ts.
// The last answer is kept on the phone, so it opens offline too.
import { useEffect, useState } from 'react';
import { List, Loading, Row, Section, Tabs, type Tone as UiTone } from '@/components/ui';
import { kvSaveSoon, memGet, memLoad, memSet } from '@/lib/db';
import { change, interpret, machineTime, workSummary, type Insights as Data, type Period, type Tone } from '@/lib/insights';
import { supabase } from '@/lib/supabase';

type Days = '7' | '30' | '90';
const UI: Record<Tone, UiTone> = { bad: 'red', warn: 'amber', good: 'green', info: 'blue' };
const num = (v: number | null | undefined, d = 1) => (v == null ? '—' : v.toLocaleString('en-IN', { maximumFractionDigits: d }));
const ago = (iso: string, now: number) => { const h = (now - new Date(iso).getTime()) / 3_600_000; return h < 1 ? 'just now' : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`; };

/** one number now, with how it moved against the period before; up is good unless lowerBetter */
function Compare({ label, cur, prev, unit, lowerBetter, d = 1 }: { label: string; cur: number | null; prev: number | null; unit?: string; lowerBetter?: boolean; d?: number }) {
  const c = change(cur, prev); const good = c == null || Math.abs(c) < 3 ? null : (c > 0) !== !!lowerBetter;
  return (
    <div className="surface rounded-2xl px-3 py-2.5">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="text-xl font-bold tabular-nums">{num(cur, d)}{unit && cur != null ? <span className="ml-0.5 text-sm font-semibold text-slate-500">{unit}</span> : null}</div>
      <div className={`text-xs tabular-nums ${good == null ? 'text-slate-500' : good ? 'text-emerald-700' : 'text-red-700'}`}>
        {c == null ? `before: ${num(prev, d)}` : `${c > 0 ? '▲' : c < 0 ? '▼' : ''} ${Math.abs(Math.round(c))}% · before ${num(prev, d)}`}</div>
    </div>);
}

const GROUPS = [
  { k: 'running', label: 'Growing', cls: 'bg-green-600' },
  { k: 'waiting', label: 'Waiting to load / start', cls: 'bg-violet-500' },
  { k: 'cleaning', label: 'Cleaning / prep', cls: 'bg-sky-500' },
  { k: 'down', label: 'Maintenance', cls: 'bg-red-600' },
] as const;
/** where machine time went: one bar split by state, legend with share and hours (never colour alone) */
function MachineTime({ p }: { p: Period }) {
  const t = machineTime(p);
  if (t.total <= 0) return <p className="text-sm text-slate-500">No machine time recorded in this period.</p>;
  return (
    <div className="surface rounded-2xl p-3">
      <div className="flex h-4 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={GROUPS.map((g) => `${g.label} ${Math.round(t.share(g.k))}%`).join(', ')}>
        {GROUPS.filter((g) => t[g.k] > 0).map((g) => <div key={g.k} className={g.cls} style={{ width: `${t.share(g.k)}%` }} title={`${g.label}: ${Math.round(t.share(g.k))}%`} />)}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm">
        {GROUPS.map((g) => <li key={g.k} className="flex items-center gap-2"><span className={`h-2.5 w-2.5 shrink-0 rounded-full ${g.cls}`} />
          <span className="min-w-0 flex-1 truncate text-slate-600">{g.label}</span><b className="tabular-nums">{Math.round(t.share(g.k))}%</b></li>)}
      </ul>
      <p className="mt-2 text-xs text-slate-500">{num(t.total, 0)} machine-hours over {p.machines} machines; {num(t.running, 0)} h growing.</p>
    </div>);
}

export default function Insights({ now }: { now: number }) {
  const [days, setDays] = useState<Days>('7');
  const [d, setD] = useState<Data | null>(() => memGet<Data>('insights_7') ?? null); const [err, setErr] = useState('');
  useEffect(() => {
    let live = true; setErr('');
    void (async () => {
      const key = `insights_${days}`; const cached = await memLoad<Data>(key); if (live) setD(cached ?? null);
      if (!navigator.onLine) { if (!cached && live) setErr('Needs internet the first time.'); return; }
      const { data, error } = await supabase().rpc('owner_insights', { p_days: Number(days) });
      if (!error) { memSet(key, data); kvSaveSoon({ [key]: data }); }
      if (!live) return;
      if (error) { if (!cached) setErr(error.message.startsWith('NOT_ALLOWED') ? 'Only people with the reports right see this.' : 'Could not load the numbers. Try again.'); return; }
      setD(data as Data);
    })();
    return () => { live = false; };
  }, [days]);
  const f = d ? interpret(d) : [];
  const c = d?.periods.cur; const p = d?.periods.prev;
  const loss = (x?: Period) => (x && x.laser_in > 0 ? ((x.laser_in - x.laser_out) / x.laser_in) * 100 : null);
  return (
    <>
      <Section title="What the numbers say">
        <Tabs value={days} onChange={setDays} items={[['7', 'Last 7 days'], ['30', '30 days'], ['90', '90 days']]} />
        {err && <p className="text-sm text-slate-500">{err}</p>}
        {!d && !err && <Loading text="Loading…" inline />}
        {d && <List>{f.map((x, i) => <Row key={i} tone={UI[x.tone]} href={x.href} chevron={!!x.href} wrap title={x.title} sub={x.detail} />)}</List>}
      </Section>

      {c && p && <Section title={`Last ${d.days} days against the ${d.days} before`}>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Compare label="Net weight grown" cur={c.net_weight} prev={p.net_weight} unit="ct" />
          <Compare label="Cycles ended" cur={c.cycles} prev={p.cycles} d={0} />
          <Compare label={`Avg growth rate (${c.cycles} cycles)`} cur={c.growth_rate} prev={p.growth_rate} unit="µm/h" d={2} />
          <Compare label="Cycle length" cur={c.cycle_hours} prev={p.cycle_hours} unit="h" />
          <Compare label="Laser loss" cur={loss(c)} prev={loss(p)} unit="%" lowerBetter />
          <Compare label="Laser turnaround" cur={c.laser_hours} prev={p.laser_hours} unit="h" lowerBetter />
          <Compare label="Polish turnaround" cur={c.polish_hours} prev={p.polish_hours} unit="h" lowerBetter />
          <Compare label="Issued to owner" cur={c.issued_weight} prev={p.issued_weight} unit="ct" />
        </div>
      </Section>}

      {c && <Section title="Where machine time goes"><MachineTime p={c} /></Section>}

      {d && <Section title="Work by person">
        {d.team.length === 0 ? <p className="text-sm text-slate-500">No entries in this period.</p> : (
          <List>{d.team.map((t) => <Row key={t.name} chevron={false} title={<span>{t.name} <span className="text-xs font-normal text-slate-500">{t.role}</span></span>}
            wrap sub={`${workSummary(t.kinds)} · last ${ago(t.last_at, now)}`} right={<b className="tabular-nums">{t.total}</b>} />)}</List>)}
      </Section>}
    </>
  );
}
