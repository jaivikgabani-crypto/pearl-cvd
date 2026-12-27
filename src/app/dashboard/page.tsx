'use client';
// Owner dashboard (05-12-2026): the floor right now, output of the last 7 / 30 / 90 days, net weight per day,
// each machine, why cycles ended, downtime, issued to owners and stock in hand. One server call (dashboard RPC);
// the last answer is kept on the phone so it opens offline too.
import { poll } from '@/lib/shared';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useKept } from '@/lib/keep';
import { Card, Empty, Page, Section, Stat, Tabs } from '@/components/ui';
import { kvSaveSoon, memGet, memLoad, memSet } from '@/lib/db';
import { machineStatus, machineStatusLabel, STATE_LABEL, type MState, useFloor } from '@/lib/floor';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type Days = '7' | '30' | '90';
interface Dash {
  server_time: string; days: number;
  now: { machines: Partial<Record<MState, number>> | null; batches_waiting: number; laser_jobs: number; laser_late: number; polish_jobs: number; polish_late: number;
    hold: number; finished: number; finished_ct: number };
  output: { cycles: number; run_hours: number; growth_rate: number | null; mkb: number | null; net_weight: number; final_cycles: number };
  running_now: number;
  per_day: { day: string; cycles: number; net_weight: number; growth_rate: number | null }[];
  machines: { code: string; state: MState | null; cycles: number; growth_rate: number | null; mkb: number | null; net_weight: number; use_pct: number | null }[];
  end_reasons: { reason: string; n: number }[];
  downtime: { reason: string; hours: number; times: number }[];
  issued: { issues: number; pieces: number; weight: number };
  stock: Record<'seeds' | 'blocks' | 'chocolates', { n: number; ct: number }>;
}

const n0 = (v: number | null | undefined) => (v ?? 0).toLocaleString('en-IN');
const ct = (v: number | null | undefined) => `${(v ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })} ct`;
const dayLabel = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const STATE_ORDER: MState[] = ['operational', 'loaded', 'available', 'cleaning', 'prep_needed', 'down'];
const STATE_DOT: Record<MState, string> = { operational: 'bg-green-600', loaded: 'bg-violet-500', available: 'bg-emerald-400', cleaning: 'bg-sky-500', prep_needed: 'bg-amber-500', down: 'bg-red-600' };

/** per day, one series, one hue (net weight or cycles ended); hover / tap a bar for the day. Bars stretch with the width, labels stay HTML. */
function DayBars({ rows }: { rows: Dash['per_day'] }) {
  const [hi, setHi] = useState<number | null>(null); const [what, setWhat] = useState<'net' | 'cycles'>('net');
  const val = (r: Dash['per_day'][number]) => (what === 'net' ? r.net_weight : r.cycles);
  const max = Math.max(...rows.map(val), 0);
  const any = rows.some((r) => r.cycles > 0);
  const W = 600, H = 160, gap = rows.length > 40 ? 1 : 2, bw = (W - gap * (rows.length - 1)) / rows.length;
  const top = what === 'net' ? (Math.ceil(max / 10) * 10 || 1) : Math.max(1, max); const r = hi != null ? rows[hi] : null;
  const unit = (v: number) => (what === 'net' ? `${v} ct` : `${v}`);
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="font-semibold">{what === 'net' ? 'Net weight per day' : 'Cycles ended per day'}</h3>
        <div className="flex rounded-lg bg-slate-100 p-0.5 text-sm" role="tablist" aria-label="Chart shows">
          {([['net', 'Net ct'], ['cycles', 'Cycles']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={what === k} onClick={() => setWhat(k)}
            className={`rounded-md px-2.5 py-1 ${what === k ? 'bg-white font-semibold shadow-sm' : 'text-slate-600'}`}>{l}</button>)}
        </div>
      </div>
      {!any ? <Empty>No cycle ended in this period.</Empty> : <>
      <div className="mb-1 h-5 text-sm tabular-nums text-slate-600" aria-live="polite">
        {r ? <><b className="text-slate-900">{dayLabel(r.day)}</b> · {ct(r.net_weight)} · {r.cycles} cycle{r.cycles === 1 ? '' : 's'}{r.growth_rate ? ` · avg ${r.growth_rate} µm/h` : ''}</>
          : <span className="text-slate-500">Tap a bar for the day</span>}
      </div>
      <div className="relative">
        <span className="pointer-events-none absolute left-0 top-0 text-[11px] text-slate-500">{unit(top)}</span>
        <span className="pointer-events-none absolute left-0 text-[11px] text-slate-500" style={{ top: 'calc(50% - 14px)' }}>{unit(what === 'net' ? top / 2 : Math.round(top / 2 * 10) / 10)}</span>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-40 w-full lg:h-48" role="img" aria-label="Per day chart" onMouseLeave={() => setHi(null)}>
          <line x1="0" x2={W} y1={H - 0.5} y2={H - 0.5} className="stroke-slate-300" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <line x1="0" x2={W} y1={H / 2} y2={H / 2} className="stroke-slate-100" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          {rows.map((d, i) => {
            const h = (val(d) / top) * (H - 14); const x = i * (bw + gap);
            return (
              <g key={d.day} onMouseEnter={() => setHi(i)} onClick={() => setHi(i)} data-day={d.day.slice(0, 10)}>
                <rect x={x} y="0" width={bw + gap} height={H} fill="transparent" />
                {h > 0 && <rect x={x} y={H - h} width={bw} height={h} className={hi === i ? 'fill-sky-800' : 'fill-sky-600'} />}
              </g>);
          })}
        </svg>
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-slate-500"><span>{dayLabel(rows[0].day)}</span><span>{dayLabel(rows[rows.length - 1].day)}</span></div>
      {what === 'net' && <p className="mt-1 text-xs text-slate-500">Net weight is counted on the day it is entered, so some days show none.</p>}
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-slate-500">Show as a table</summary>
        <table className="mt-2 w-full tabular-nums">
          <thead><tr className="text-left text-slate-500"><th className="font-medium">Day</th><th className="text-right font-medium">Cycles</th><th className="text-right font-medium">Net ct</th><th className="text-right font-medium">Avg µm/h</th></tr></thead>
          <tbody>{rows.filter((d) => d.cycles > 0).map((d) => <tr key={d.day} className="border-t border-slate-100"><td>{dayLabel(d.day)}</td><td className="text-right">{d.cycles}</td><td className="text-right">{d.net_weight || '—'}</td><td className="text-right">{d.growth_rate ?? '—'}</td></tr>)}</tbody>
        </table>
      </details></>}
    </div>);
}

/** label · thin bar · value, sorted biggest first */
function HBars({ rows, unit }: { rows: { label: string; v: number; sub?: string }[]; unit: (v: number) => string }) {
  const max = Math.max(...rows.map((r) => r.v), 0) || 1;
  return (
    <ul className="space-y-2.5">{rows.map((r) => (
      <li key={r.label}>
        <div className="flex items-baseline justify-between gap-2 text-sm"><span className="truncate">{r.label}</span>
          <span className="shrink-0 tabular-nums text-slate-600">{unit(r.v)}{r.sub ? <span className="text-slate-500"> · {r.sub}</span> : null}</span></div>
        <div className="mt-1 h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-sky-600" style={{ width: `${Math.max(2, (r.v / max) * 100)}%` }} /></div>
      </li>))}</ul>);
}

export default function Dashboard() {
  const { can, online } = useSession(); const { floor } = useFloor();
  const [days, setDays] = useKept<Days>('dashboard.days', '30');
  const [d, setD] = useState<Dash | null>(() => memGet<Dash>(`dash_${days}`) ?? null); const shown = useRef(days); const [err, setErr] = useState<string | null>(null); const [saved, setSaved] = useState(false);

  const load = useCallback(async (k: Days) => {
    shown.current = k;   // an answer for 30 days that comes after tapping 90 is kept, not shown
    const cached = await memLoad<Dash>(`dash_${k}`); if (shown.current !== k) return; if (cached) { setD(cached); setSaved(true); }
    if (!navigator.onLine) { if (!cached) setErr('Offline. The dashboard needs internet the first time.'); return; }
    const { data, error } = await supabase().rpc('dashboard', { p_days: Number(k) });
    if (!error) { memSet(`dash_${k}`, data); kvSaveSoon({ [`dash_${k}`]: data }); }
    if (shown.current !== k) return;
    if (error) { if (!cached) setErr(error.message.includes('NOT_ALLOWED') ? 'You do not have the right to see reports.' : error.message); return; }
    setD(data as Dash); setSaved(false); setErr(null);
  }, []);
  useEffect(() => { void load(days); return poll(() => void load(days), 5 * 60_000); }, [days, load]);

  if (!can('reports.view')) return <Page title="Dashboard" back="/more"><Empty>You do not have the right to see reports.</Empty></Page>;
  // "running now" = machineStatus() 'running' on the floor copy, like the Machines board (audit P1-6): the server's running_now counts open
  // cycles, which include shut-down machines waiting for their result. The server number is kept only when the floor is not loaded.
  const fm = floor?.machines; const runningNow = fm ? fm.filter((x) => machineStatus(x) === 'running').length : d?.running_now ?? 0;
  const rowOf = (code: string, state: MState) => { const f = fm?.find((y) => y.code === code); return f ? { label: machineStatusLabel(f), dot: machineStatus(f) === 'shut' ? 'bg-indigo-500' : machineStatus(f) === 'available' ? STATE_DOT.available : STATE_DOT[state] } : { label: STATE_LABEL[state], dot: STATE_DOT[state] }; };
  const shutNow = fm ? fm.filter((x) => machineStatus(x) === 'shut').length : 0;
  const m: Partial<Record<MState, number>> = fm ? fm.reduce<Partial<Record<MState, number>>>((acc, x) => {
    const st = machineStatus(x); if (st === 'shut') return acc;
    const k: MState = st === 'running' ? 'operational' : st === 'available' ? 'available' : x.state; return { ...acc, [k]: (acc[k] ?? 0) + 1 };
  }, {}) : d?.now.machines ?? {}; const totalM = Object.values(m).reduce((a, b) => a + (b ?? 0), 0) + shutNow;
  const asOf = d ? new Date(d.server_time).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

  return (
    <Page title="Dashboard" sub={d ? `As of ${asOf}${saved && !online ? ' · offline copy' : ''}` : 'Loading…'} back="/more" wide>
      {err && !d && <Empty>{err}</Empty>}
      {d && <div className="space-y-6">
        <Section title="Right now">
          <Card>
            <div className="flex items-baseline justify-between"><span className="text-sm text-slate-500">Machines</span><Link href="/machines" className="text-sm font-semibold text-slate-900 underline">Open →</Link></div>
            <div className="mt-2 flex h-3 overflow-hidden rounded-full bg-slate-100" aria-hidden>
              {STATE_ORDER.filter((s) => m[s]).map((s) => <div key={s} className={`${STATE_DOT[s]} border-r-2 border-white last:border-r-0`} style={{ width: `${(m[s]! / totalM) * 100}%` }} />)}
              {shutNow > 0 && <div className="bg-indigo-500 border-r-2 border-white last:border-r-0" style={{ width: `${(shutNow / totalM) * 100}%` }} />}
            </div>
            <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
              {STATE_ORDER.map((s) => <li key={s} className="flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-full ${STATE_DOT[s]}`} />{STATE_LABEL[s]}<b className="ml-auto tabular-nums">{m[s] ?? 0}</b></li>)}
              {fm && <li className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-indigo-500" />Shut down<b className="ml-auto tabular-nums">{shutNow}</b></li>}
            </ul>
          </Card>
          <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Link href="/batches"><Stat label="Batches waiting" value={n0(d.now.batches_waiting)} sub="for a machine" tone={d.now.batches_waiting ? 'amber' : undefined} /></Link>
            <Link href="/laser"><Stat label="At the laser" value={n0(d.now.laser_jobs)} sub={d.now.laser_late ? `${d.now.laser_late} late` : 'none late'} tone={d.now.laser_late ? 'red' : undefined} /></Link>
            <Link href="/polish"><Stat label="At polish" value={n0(d.now.polish_jobs)} sub={d.now.polish_late ? `${d.now.polish_late} over 24 h` : 'none late'} tone={d.now.polish_late ? 'red' : undefined} /></Link>
            {(() => { const st = <Stat label="Hold pieces" value={n0(d.now.hold)} sub="out of a batch" tone={d.now.hold ? 'amber' : undefined} />; return can('admin.manage') ? <Link href="/hold">{st}</Link> : <div>{st}</div>; })()}
            <Link href="/final" className="col-span-2 lg:col-span-4"><Stat label="Finished, to issue" value={n0(d.now.finished)} sub={ct(d.now.finished_ct)} tone={d.now.finished ? 'green' : undefined} /></Link>
          </div>
        </Section>

        <Section title="Output">
          <Tabs value={days} onChange={setDays} items={[['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days']]} />
          <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Net weight" value={ct(d.output.net_weight)} sub={`${d.output.cycles} cycle${d.output.cycles === 1 ? '' : 's'} ended${d.output.final_cycles ? ` · ${d.output.final_cycles} final` : ''}`} />
            <Stat label="Avg growth rate" value={d.output.growth_rate ?? '—'} sub={`µm/h · average of ${d.output.cycles} cycle${d.output.cycles === 1 ? '' : 's'}`} />
            <Stat label="MKB" value={d.output.mkb != null ? `${d.output.mkb}%` : '—'} sub="average" />
            <Stat label="Run hours" value={n0(d.output.run_hours)} sub={`${runningNow} running now`} />
          </div>
          <Card className="mt-3"><DayBars rows={d.per_day} /></Card>
        </Section>

        <Section title="Machines">
          {d.machines.length === 0 ? <Empty>No machines.</Empty> : (
            <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-900/5">
              <table className="w-full text-[13px] tabular-nums sm:text-sm" aria-label="Machines">
                <thead><tr className="border-b border-slate-100 text-left text-slate-500">
                  <th className="px-1.5 py-2 sm:px-2.5 font-medium">Machine</th><th className="hidden px-1.5 py-2 sm:px-2.5 font-medium sm:table-cell">Now</th><th className="px-1.5 py-2 sm:px-2.5 text-right font-medium">Cycles</th>
                  <th className="px-1.5 py-2 sm:px-2.5 text-right font-medium">Avg µm/h</th><th className="px-1.5 py-2 sm:px-2.5 text-right font-medium">MKB</th><th className="px-1.5 py-2 sm:px-2.5 text-right font-medium">Net ct</th><th className="px-1.5 py-2 sm:px-2.5 text-right font-medium sm:text-left">Use</th></tr></thead>
                <tbody>{[...d.machines].sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true })).map((x) => (
                  <tr key={x.code} className="border-b border-slate-50 last:border-0">
                    <td className="px-1.5 py-2 sm:px-2.5 font-semibold"><Link href={`/machine?code=${x.code}`} className="inline-flex items-center gap-1.5 text-slate-900 underline">{x.state && <span className={`h-2 w-2 rounded-full sm:hidden ${rowOf(x.code, x.state).dot}`} aria-label={rowOf(x.code, x.state).label} />}{x.code}</Link></td>
                    <td className="hidden whitespace-nowrap px-1.5 py-2 sm:px-2.5 sm:table-cell">{x.state ? <span className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${rowOf(x.code, x.state).dot}`} />{rowOf(x.code, x.state).label}</span> : '—'}</td>
                    <td className="px-1.5 py-2 sm:px-2.5 text-right">{x.cycles || '—'}</td><td className="px-1.5 py-2 sm:px-2.5 text-right">{x.growth_rate ?? '—'}</td>
                    <td className="px-1.5 py-2 sm:px-2.5 text-right">{x.mkb != null ? `${x.mkb}%` : '—'}</td><td className="px-1.5 py-2 sm:px-2.5 text-right">{x.net_weight || '—'}</td>
                    <td className="px-1.5 py-2 sm:px-2.5"><div className="flex items-center gap-2"><div className="hidden h-1.5 w-16 rounded-full bg-slate-100 sm:block"><div className="h-1.5 rounded-full bg-sky-600" style={{ width: `${Math.min(100, x.use_pct ?? 0)}%` }} /></div><span className="w-10 text-right">{Math.round(x.use_pct ?? 0)}%</span></div></td>
                  </tr>))}</tbody>
              </table>
              <p className="px-3 pb-2 text-xs text-slate-500">Use = hours a cycle was running in the period.</p>
            </div>)}
        </Section>

        <div className="grid gap-6 lg:grid-cols-2">
          <Section title="Why cycles ended">
            <Card>{d.end_reasons.length ? <HBars rows={d.end_reasons.map((r) => ({ label: r.reason, v: r.n }))} unit={(v) => `${v} cycle${v === 1 ? '' : 's'}`} /> : <p className="text-slate-500">No cycle ended in this period.</p>}</Card>
          </Section>
          <Section title="Downtime">
            <Card>{d.downtime.length ? <HBars rows={d.downtime.map((r) => ({ label: r.reason, v: r.hours, sub: `${r.times}×` }))} unit={(v) => `${v} h`} /> : <p className="text-slate-500">No machine was down in this period.</p>}</Card>
          </Section>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Section title="Issued to owners">
            <Link href="/final"><Stat label={`In the last ${d.days} days`} value={ct(d.issued.weight)} sub={`${n0(d.issued.pieces)} pcs · ${n0(d.issued.issues)} slip${d.issued.issues === 1 ? '' : 's'}`} /></Link>
          </Section>
          <Section title="Stock in hand">
            <Link href="/stock"><Card><ul className="space-y-1.5 text-sm tabular-nums">
              {(['seeds', 'blocks', 'chocolates'] as const).map((k) => <li key={k} className="flex justify-between"><span className="capitalize">{k}</span><span><b>{n0(d.stock[k].n)}</b> <span className="text-slate-500">· {ct(d.stock[k].ct)}</span></span></li>)}
            </ul></Card></Link>
          </Section>
        </div>
      </div>}
    </Page>);
}
