'use client';
// What a Run Feed card opens to (0201, owner 30-12-2026): the machine's own times, a before → after table (or, for a shift digest, its
// 12 hours as small charts), what people wrote, and the photos. Gas % from the set point is for everyone; a gas's own flow only for an
// Owner who has unlocked (the server sends no CH4 / N2 / CO2 / Ar to anyone else).
import { createPortal } from 'react-dom';
import Sheet from '@/components/ui/Sheet';
import { isOpen } from '@/lib/recipeLock';
import { fmtN } from '@/lib/runInsight';
import { type PlcPoint, PLC_PARAMS, pointsOf, type Series, stretches } from '@/lib/plcSeries';
import type { FeedEntry } from '@/lib/runFeed';
import { useLive } from '@/lib/runSignal';
import { supabase } from '@/lib/supabase';

const TZ = 'Asia/Kolkata';
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: TZ, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const HOUR = 3_600_000;
const RAW = ['h2', 'ch4', 'n2', 'co2', 'ar'];
const DRIFT = RAW.map((g) => `${g}_drift`);
const WATER = ['chamber_flow', 'stage_flow', 'mw_flow'];
const COLOR = ['text-slate-900', 'text-amber-600', 'text-violet-600', 'text-emerald-600', 'text-red-600'];
const meta = (k: string) => PLC_PARAMS.find((p) => p.key === k) ?? { key: k, label: k, unit: '' };

/** the digest's charts: title, unit and the lines of each */
export const chartsFor = (raw: boolean): { t: string; unit: string; keys: string[] }[] => [
  { t: 'Temp', unit: '°C', keys: ['temperature_c'] }, { t: 'Power', unit: 'W', keys: ['fp_w'] }, { t: 'Pressure', unit: 'Torr', keys: ['pres_chamber_torr'] },
  { t: 'Water flow', unit: '', keys: WATER }, { t: 'Gas drift from set point', unit: '%', keys: DRIFT },
  ...(raw ? RAW.map((g) => ({ t: meta(g).label, unit: 'sccm', keys: [g] })) : [])];

const mean = (p: PlcPoint[]) => (p.length ? p.reduce((a, x) => a + x.avg, 0) / p.length : null);
export type Row = { key: string; label: string; unit: string; before: number | null; after: number | null };
/** every parameter in the hour before the moment began and the hour after it ended */
export function deltaRows(s: Series | null, span: { from: string; to: string }, raw: boolean): Row[] {
  const a = Date.parse(span.from), b = Date.parse(span.to);
  return PLC_PARAMS.filter((p) => raw || !RAW.includes(p.key)).flatMap((p) => {
    const pts = pointsOf(s, p.key).map((x) => ({ ...x, t: Date.parse(x.at) }));
    const before = mean(pts.filter((x) => x.t >= a - HOUR && x.t < a)), after = mean(pts.filter((x) => x.t > b && x.t <= b + HOUR));
    return before === null && after === null ? [] : [{ key: p.key, label: p.label, unit: p.unit, before, after }];
  });
}
const num = (v: number | null) => (v === null ? '—' : fmtN(Math.round(v * 10) / 10));

function Chart({ title, unit, series, keys, from, to }: { title: string; unit: string; series: Series; keys: string[]; from: number; to: number }) {
  const lines = keys.map((k, i) => ({ k, c: COLOR[i % COLOR.length], p: pointsOf(series, k).filter((x) => Date.parse(x.at) >= from - HOUR && Date.parse(x.at) <= to) })).filter((l) => l.p.length);
  if (!lines.length) return null;
  const all = lines.flatMap((l) => l.p.map((x) => x.avg)); const lo = Math.min(...all), hi = Math.max(...all), pad = (hi - lo) * 0.1 || 1;
  const X = (at: string) => Math.max(0, Math.min(320, ((Date.parse(at) - from) / (to - from || 1)) * 320));
  const Y = (v: number) => 4 + (1 - (v - lo + pad) / (hi - lo + 2 * pad)) * 72;
  return <figure data-chart={title} className="rounded-xl bg-slate-500/5 p-2">
    <figcaption className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs text-slate-600"><b className="text-sm font-semibold text-slate-900">{title}</b>
      <span className="tabular-nums">{num(lo)}{lo !== hi ? ` – ${num(hi)}` : ''} {unit}</span></figcaption>
    <svg viewBox="0 0 320 80" className="mt-1 block h-auto w-full" role="img" aria-label={`${title} over the shift`}>
      {lines.map((l) => <g key={l.k} className={l.c}>{stretches(l.p).map((g) => (g.length > 1
        ? <polyline key={g[0].at} points={g.map((x) => `${X(x.at).toFixed(1)},${Y(x.avg).toFixed(1)}`).join(' ')} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round" />
        : <circle key={g[0].at} cx={X(g[0].at)} cy={Y(g[0].avg)} r={2} fill="currentColor" />))}</g>)}
    </svg>
    {lines.length > 1 && <p className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-slate-700">{lines.map((l) => <span key={l.k} className="inline-flex items-center gap-1"><span aria-hidden className={`h-2 w-2 rounded-full bg-current ${l.c}`} />{meta(l.k).label.replace(' MFC drift', '')}</span>)}</p>}
  </figure>;
}

const Head = ({ children }: { children: React.ReactNode }) => <h3 className="text-sm font-semibold text-slate-700">{children}</h3>;

export default function FeedDetail<P>({ e, title, machineId, who, connected, label, unit, photos, close }: {
  e: FeedEntry<P>; title: string; machineId: string; who: string | null; connected: boolean;
  label: (k: string) => string; unit: (k: string) => string; /** the card's photos, drawn by the feed */ photos: React.ReactNode; close: () => void }) {
  const raw = isOpen(who); const digest = e.type === 'digest';
  const span = e.span ?? { from: e.at, to: e.at };
  // exact machine times: what the log was paired with, else when this card's own signal began and ended
  const times = e.plc?.length ? e.plc : !digest && e.span ? [{ t: 'Started', at: e.span.from }, ...(e.span.to !== e.span.from ? [{ t: 'Ended', at: e.span.to }] : [])] : [];
  const from = digest ? Date.parse(span.from) : Date.parse(span.from) - 1.5 * HOUR, to = digest ? Date.parse(span.from) + 12 * HOUR : Date.parse(span.to) + 1.5 * HOUR;
  const series = useLive<Series>(connected && who ? `detail:${who}:${e.id}:${from}:${to}${raw ? ':open' : ''}` : null,
    () => supabase().rpc('telemetry_series', { p_machine: machineId, p_from: new Date(digest ? from - HOUR : from).toISOString(), p_to: new Date(to).toISOString() }));
  const rows = !digest && series ? deltaRows(series, span, raw) : [];
  const wrote = digest ? e.notes ?? [] : [e];
  const said = wrote.filter((x) => x.lines.length || x.plan || x.defects?.length || x.events?.length);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <Sheet label={`${title} details`} width="max-w-xl" close={close} title={title}
      sub={digest ? `${when(span.from)} – ${when(new Date(to).toISOString())}` : `${when(e.at)}${e.by ? ` · ${e.by}` : ''}`}>
      {!!times.length && <section className="space-y-1"><Head>Machine times</Head>
        <dl className="surface divide-y divide-slate-500/10 text-sm">{times.map((p) => <div key={p.t + p.at} className="flex justify-between gap-2 px-3 py-2"><dt className="text-slate-700">{p.t}</dt><dd className="font-semibold tabular-nums">{when(p.at)}</dd></div>)}</dl></section>}

      {!!e.changes.length && <section className="space-y-1"><Head>Changed by hand</Head>
        <Table rows={e.changes.map((c) => ({ key: c.k, label: label(c.k), unit: unit(c.k), before: c.from, after: c.to }))} /></section>}
      {!digest && connected && <section className="space-y-1"><Head>Machine log · hour before → hour after</Head>
        {rows.length ? <Table rows={rows} /> : <p className="text-sm text-slate-600">{series ? 'The log holds nothing around this moment.' : 'Loading the machine log…'}</p>}</section>}
      {digest && connected && <section className="space-y-2"><Head>12-hour parameters</Head>
        {series ? chartsFor(raw).map((c) => <Chart key={c.t} title={c.t} unit={c.unit} keys={c.keys} series={series} from={from} to={to} />) : <p className="text-sm text-slate-600">Loading the machine log…</p>}</section>}

      {said.length > 0 && <section className="space-y-1"><Head>{digest ? 'Observations, plan and defects' : 'What was written'}</Head>
        <ul className="surface divide-y divide-slate-500/10 text-sm">{said.map((x) => <li key={x.id} className="space-y-0.5 px-3 py-2">
          {digest && <p className="text-xs text-slate-600">{when(x.at)}{x.by ? ` · ${x.by}` : ''}{x.type === 'defect' ? ' · Defect report' : ''}</p>}
          {!!(x.defects?.length || x.events?.length) && <p className="font-semibold text-amber-800">{[...(x.defects ?? []).map((d) => `${d.label}${d.n !== null ? ` ${d.n} pc${d.n === 1 ? '' : 's'}` : ''}`), ...(x.events ?? [])].join(' · ')}</p>}
          {x.lines.map((l, i) => <p key={i} className="text-slate-900">{l.tone === 'quote' ? `“${l.t}”` : l.t}</p>)}
          {x.plan && <p className="text-slate-700">Plan: {x.plan.t}</p>}</li>)}</ul></section>}
      {photos && <section className="space-y-1"><Head>Photos</Head>{photos}</section>}
    </Sheet>, document.body);
}

function Table({ rows }: { rows: Row[] }) {
  return <table className="surface w-full text-sm"><thead><tr className="text-left text-xs text-slate-600"><th className="px-3 py-1.5 font-medium">Parameter</th><th className="px-1 py-1.5 text-right font-medium">Before</th><th className="px-1 py-1.5 text-right font-medium">After</th><th className="px-3 py-1.5 text-right font-medium">Change</th></tr></thead>
    <tbody>{rows.map((r) => { const d = r.before !== null && r.after !== null ? Math.round((r.after - r.before) * 10) / 10 : null;
      return <tr key={r.key} className="border-t border-slate-500/10"><th scope="row" className="px-3 py-1.5 text-left font-normal text-slate-800">{r.label}{r.unit && <span className="text-xs text-slate-600"> {r.unit}</span>}</th>
        <td className="px-1 py-1.5 text-right tabular-nums">{num(r.before)}</td><td className="px-1 py-1.5 text-right font-semibold tabular-nums">{num(r.after)}</td>
        <td className="px-3 py-1.5 text-right text-xs tabular-nums text-slate-700">{d === null ? '' : d === 0 ? '±0' : `${d > 0 ? '▲' : '▼'} ${fmtN(Math.abs(d))}`}</td></tr>; })}</tbody></table>;
}
