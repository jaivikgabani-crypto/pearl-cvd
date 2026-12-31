'use client';
// What a Run Feed card opens to (0201, owner 30-12-2026): the machine's own times, charts a finger can scrub (30 minutes each side of the
// event, or a shift digest's 12 hours), the event's own start → end values, what people wrote, and the photos. Gas % from the set point is for everyone; a gas's own flow only for an
// Owner who has unlocked (the server sends no CH4 / N2 / CO2 / Ar to anyone else).
import { useState } from 'react';
import { createPortal } from 'react-dom';
import ScrubChart, { nearest, type ScrubPoint } from './ScrubChart';
import Sheet from '@/components/ui/Sheet';
import { isOpen } from '@/lib/recipeLock';
import { fmtN } from '@/lib/runInsight';
import { PLC_PARAMS, pointsOf, type Series } from '@/lib/plcSeries';
import type { FeedEntry } from '@/lib/runFeed';
import { useLive, useShownSeries } from '@/lib/runSignal';
import { supabase } from '@/lib/supabase';

const TZ = 'Asia/Kolkata';
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: TZ, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const clockAt = (t: number) => new Date(t).toLocaleTimeString('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
const HOUR = 3_600_000; const MIN = 60_000;
const RAW = ['h2', 'ch4', 'n2', 'co2', 'ar'];
const DRIFT = RAW.map((g) => `${g}_drift`);
const WATER = ['chamber_flow', 'stage_flow', 'mw_flow'];
const COLOR = ['text-slate-900', 'text-amber-600', 'text-violet-600', 'text-emerald-600', 'text-red-600'];
const meta = (k: string) => PLC_PARAMS.find((p) => p.key === k) ?? { key: k, label: k, unit: '' };

/** the charts of a sheet: title, unit and the lines of each (one with nothing to draw is left out) */
export const chartsFor = (raw: boolean): { t: string; unit: string; keys: string[] }[] => [
  { t: 'Temp', unit: '°C', keys: ['temperature_c'] }, { t: 'Power', unit: 'W', keys: ['fp_w'] }, { t: 'Pressure', unit: 'Torr', keys: ['pres_chamber_torr'] },
  { t: 'Reflected power', unit: 'W', keys: ['rp_w'] }, { t: 'Water flow', unit: '', keys: WATER }, { t: 'CDA air', unit: 'bar', keys: ['cda_bar'] },
  { t: 'Gas drift from set point', unit: '%', keys: DRIFT },
  ...(raw ? RAW.map((g) => ({ t: meta(g).label, unit: 'sccm', keys: [g] })) : [])];

const at = (s: Series, key: string): ScrubPoint[] => pointsOf(s, key).map((x) => ({ t: Date.parse(x.at), v: x.avg, min: x.min, max: x.max, hour: x.hour, recipe: x.recipe }));
const MOVED: Record<string, string> = { temp: 'temperature_c', fp: 'fp_w', pres: 'pres_chamber_torr' };
export type Row = { key: string; label: string; unit: string; before: number | null; after: number | null };
/** every parameter at the event's start and at its end: what moved as the log itself counted it, the rest from the minute readings
 *  at those two moments. Never an average over an hour. */
export function edgeRows(s: Series | null, span: { from: string; to: string }, raw: boolean, moves: { k: string; from: number; to: number }[] = []): Row[] {
  const a = Date.parse(span.from), b = Date.parse(span.to);
  return PLC_PARAMS.filter((p) => raw || !RAW.includes(p.key)).flatMap((p) => {
    const m = moves.find((x) => MOVED[x.k] === p.key);
    if (m) return [{ key: p.key, label: p.label, unit: p.unit, before: m.from, after: m.to }];
    if (!s || b <= a) return [];
    const pts = at(s, p.key).filter((x) => !x.hour);
    const before = nearest(pts, a)?.v ?? null, after = nearest(pts, b)?.v ?? null;
    return before === null && after === null ? [] : [{ key: p.key, label: p.label, unit: p.unit, before, after }];
  });
}
const num = (v: number | null) => (v === null ? '—' : fmtN(Math.round(v * 10) / 10));
const short = (k: string) => meta(k).label.replace(' MFC drift', '').replace(' water flow', '');

/** the charts one under another, one hairline through all of them */
function Stack({ series, from, to, shade, raw }: { series: Series; from: number; to: number; shade?: { from: number; to: number }; raw: boolean }) {
  const [cursor, setCursor] = useState<number | null>(null);
  const reach = Math.max(6, series.step) * MIN;
  const charts = chartsFor(raw).flatMap((c) => {
    const lines = c.keys.map((k, i) => ({ key: k, cls: COLOR[i % COLOR.length], log: true, pts: at(series, k).filter((x) => x.t >= from - 31 * MIN && x.t <= to + 31 * MIN) })).filter((l) => l.pts.length);
    return lines.length ? [{ ...c, lines }] : [];
  });
  if (!charts.length) return <p className="text-sm text-slate-600">The log holds nothing around this moment.</p>;
  const hourly = !charts.some((c) => c.lines.some((l) => l.pts.some((p) => !p.hour)));
  const recipe = cursor === null ? null : charts.flatMap((c) => c.lines).map((l) => nearest(l.pts, cursor, reach)?.recipe).find(Boolean) ?? null;
  return <div className="space-y-2">
    <p className="text-xs text-slate-600">{hourly ? 'Older than 48 h: the log keeps hourly averages only. ' : ''}Drag across a chart to read any moment.</p>
    {charts.map((c) => {
      const all = c.lines.flatMap((l) => l.pts.map((x) => x.v)); const lo = Math.min(...all), hi = Math.max(...all), room = (hi - lo) * 0.1 || 1;
      const now = (i: number) => (cursor === null ? null : nearest(c.lines[i].pts, cursor, reach));
      const one = c.lines.length === 1;
      return <figure key={c.t} data-chart={c.t} className="rounded-xl bg-slate-500/5 p-2">
        <figcaption className="flex min-h-7 items-center justify-between gap-x-2 text-xs text-slate-600"><b className="shrink-0 text-sm font-semibold text-slate-900">{c.t}</b>
          {cursor === null ? <span className="tabular-nums">{num(lo)}{lo !== hi ? ` – ${num(hi)}` : ''} {c.unit}</span>
            : <span data-readout className="min-w-0 truncate rounded-full bg-slate-500/15 px-2.5 py-1 font-semibold tabular-nums text-slate-900">{clockAt(cursor)}{one ? ` · ${num(now(0)?.v ?? null)} ${c.unit}` : ''}{recipe ? ` · ${recipe}` : ''}</span>}</figcaption>
        <ScrubChart label={`${c.t}: drag to read a moment`} from={from} to={to} lines={c.lines} lo={lo - room} hi={hi + room} shade={shade} cursor={cursor} onCursor={setCursor} reach={reach} />
        {!one && <p className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-slate-700">{c.lines.map((l, i) => <span key={l.key} className="inline-flex items-center gap-1 tabular-nums"><span aria-hidden className={`h-2 w-2 rounded-full bg-current ${l.cls}`} />{short(l.key)}{cursor !== null && <b className="text-slate-900">{num(now(i)?.v ?? null)}</b>}</span>)}</p>}
      </figure>;
    })}
    <p className="flex justify-between text-[11px] tabular-nums text-slate-600" aria-hidden><span>{clockAt(from)}</span><span>{clockAt(to)}</span></p>
  </div>;
}

/** the recipe the machine itself named (0198: a name everyone may read, never its gases) */
export const RecipeBadge = ({ name }: { name: string }) => <span data-recipe className="rounded-full bg-violet-500/10 px-2 py-0.5 text-xs font-semibold text-violet-800">{name}</span>;

const Head = ({ children }: { children: React.ReactNode }) => <h3 className="text-sm font-semibold text-slate-700">{children}</h3>;

export default function FeedDetail<P>({ e, title, machineId, who, connected, label, unit, photos, close }: {
  e: FeedEntry<P>; title: string; machineId: string; who: string | null; connected: boolean;
  label: (k: string) => string; unit: (k: string) => string; /** the card's photos, drawn by the feed */ photos: React.ReactNode; close: () => void }) {
  const raw = isOpen(who); const digest = e.type === 'digest';
  const span = e.span ?? { from: e.at, to: e.at };
  // exact machine times: what the log was paired with, else when this card's own signal began and ended
  const times = e.plc?.length ? e.plc : !digest && e.span ? [{ t: 'Started', at: e.span.from }, ...(e.span.to !== e.span.from ? [{ t: 'Ended', at: e.span.to }] : [])] : [];
  const from = digest ? Date.parse(span.from) : Date.parse(span.from) - 30 * MIN, to = digest ? Date.parse(span.from) + 12 * HOUR : Date.parse(span.to) + 30 * MIN;
  const series = useShownSeries(useLive<Series>(connected && who ? `detail:${who}:${e.id}:${from}:${to}${raw ? ':open' : ''}` : null,
    () => supabase().rpc('telemetry_series', { p_machine: machineId, p_from: new Date(from).toISOString(), p_to: new Date(to).toISOString() })));
  const rows = digest ? [] : edgeRows(series ?? null, span, raw, e.moves);
  const wrote = digest ? e.notes ?? [] : [e];
  const said = wrote.filter((x) => x.lines.length || x.plan || x.defects?.length || x.events?.length);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <Sheet label={`${title} details`} width="max-w-xl" close={close} title={title}
      sub={digest ? `${when(span.from)} – ${when(new Date(to).toISOString())}` : `${when(e.at)}${e.by ? ` · ${e.by}` : ''}`}>
      {!!e.recipes?.length && <p className="flex flex-wrap gap-1.5" aria-label="Recipe">{e.recipes.map((r) => <RecipeBadge key={r} name={r} />)}</p>}
      {!!times.length && <section className="space-y-1"><Head>Machine times</Head>
        <dl className="surface divide-y divide-slate-500/10 text-sm">{times.map((p) => <div key={p.t + p.at} className="flex justify-between gap-2 px-3 py-2"><dt className="text-slate-700">{p.t}</dt><dd className="font-semibold tabular-nums">{when(p.at)}</dd></div>)}</dl></section>}

      {!!e.changes.length && <section className="space-y-1"><Head>Changed by hand</Head>
        <Table rows={e.changes.map((c) => ({ key: c.k, label: label(c.k), unit: unit(c.k), before: c.from, after: c.to }))} /></section>}
      {connected && <section className="space-y-2"><Head>{digest ? '12-hour parameters' : 'Machine log · 30 minutes each side'}</Head>
        {series ? <Stack series={series} from={from} to={to} raw={raw} shade={digest ? undefined : { from: Date.parse(span.from), to: Date.parse(span.to) }} /> : <p className="text-sm text-slate-600">Loading the machine log…</p>}</section>}
      {rows.length > 0 && <section className="space-y-1"><Head>Event start → end</Head><Table rows={rows} ends={['Start', 'End']} /></section>}

      {said.length > 0 && <section className="space-y-1"><Head>{digest ? 'Observations, plan and defects' : 'What was written'}</Head>
        <ul className="surface divide-y divide-slate-500/10 text-sm">{said.map((x) => <li key={x.id} className="space-y-0.5 px-3 py-2">
          {digest && <p className="text-xs text-slate-600">{when(x.at)}{x.by ? ` · ${x.by}` : ''}{x.type === 'defect' ? ' · Defect report' : ''}</p>}
          {!!(x.defects?.length || x.events?.length) && <p className="font-semibold text-amber-800">{[...(x.defects ?? []).map((d) => `${d.label}${d.n !== null ? ` ${d.n} pc${d.n === 1 ? '' : 's'}` : ''}`), ...(x.events ?? [])].join(' · ')}</p>}
          {x.lines.map((l, i) => <p key={i} className="text-slate-900">{l.tone === 'quote' ? `“${l.t}”` : l.t}</p>)}
          {x.plan && <p className="text-slate-700">Plan: {x.plan.t}</p>}</li>)}</ul></section>}
      {photos && <section className="space-y-1"><Head>Photos</Head>{photos}</section>}
    </Sheet>, document.body);
}

function Table({ rows, ends = ['Before', 'After'] }: { rows: Row[]; ends?: [string, string] }) {
  return <table className="surface w-full text-sm"><thead><tr className="text-left text-xs text-slate-600"><th className="px-3 py-1.5 font-medium">Parameter</th><th className="px-1 py-1.5 text-right font-medium">{ends[0]}</th><th className="px-1 py-1.5 text-right font-medium">{ends[1]}</th><th className="px-3 py-1.5 text-right font-medium">Change</th></tr></thead>
    <tbody>{rows.map((r) => { const d = r.before !== null && r.after !== null ? Math.round((r.after - r.before) * 10) / 10 : null;
      return <tr key={r.key} className="border-t border-slate-500/10"><th scope="row" className="px-3 py-1.5 text-left font-normal text-slate-800">{r.label}{r.unit && <span className="text-xs text-slate-600"> {r.unit}</span>}</th>
        <td className="px-1 py-1.5 text-right tabular-nums">{num(r.before)}</td><td className="px-1 py-1.5 text-right font-semibold tabular-nums">{num(r.after)}</td>
        <td className="px-3 py-1.5 text-right text-xs tabular-nums text-slate-700">{d === null ? '' : d === 0 ? '±0' : `${d > 0 ? '▲' : '▼'} ${fmtN(Math.abs(d))}`}</td></tr>; })}</tbody></table>;
}
