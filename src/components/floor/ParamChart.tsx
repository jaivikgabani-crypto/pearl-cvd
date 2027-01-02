'use client';
// Detailed parameter chart (owner 20-12-2026): tap a parameter row on /machine → Parameters to see the whole run at full size:
// labelled Y values, run hours on X, the set point (dashed steps) beside the actual where there is one, drag to read a moment,
// and a newest-first reading log under it (time, value, change, operator).
// 0200 (owner 29-12-2026): on a connected machine the line is the machine's own log (hours older than 48 h with a light min-max
// band, the minutes after). Owner 02-01-2027: hand readings and log are ONE continuous line with small marks at the hand readings,
// the Y axis is fitted to what the run actually did, and a finger on the chart only scrubs.
import Sheet from '@/components/ui/Sheet';
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { fmtN, num, type Reading } from '@/lib/runInsight';
import { type PlcPoint } from '@/lib/plcSeries';
import ScrubChart, { type ScrubLine, type ScrubPoint } from './ScrubChart';

const TZ = 'Asia/Kolkata';
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: TZ, day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });

export type ChartParam = { key: string; label: string; unit: string; set?: string };
type Pt = { at: string; h: number; v: number; s: number | null; by: string | null };

/** nice round ticks between lo and hi */
function ticks(lo: number, hi: number, n = 5): number[] {
  if (lo === hi) { lo -= 1; hi += 1; }
  const raw = (hi - lo) / (n - 1); const mag = 10 ** Math.floor(Math.log10(raw)); const step = [1, 2, 2.5, 5, 10].map((x) => x * mag).find((x) => x >= raw) ?? raw;
  const start = Math.floor(lo / step) * step; const out: number[] = [];
  for (let v = start; v <= hi + step * 0.999 && out.length < 12; v += step) out.push(Math.round(v / step) * step);
  return out;
}

/** the Y axis round what the run did, with a little air: a chamber between 90 and 100 is not drawn from 0 */
export function fitY(all: number[]): { lo: number; hi: number; ticks: number[] } {
  if (!all.length) return { lo: 0, hi: 1, ticks: [0, 1] };
  const min = Math.min(...all), max = Math.max(...all); const pad = (max - min) * 0.12 || Math.max(Math.abs(max) * 0.02, 1);
  const lo = min >= 0 ? Math.max(0, min - pad) : min - pad, hi = max + pad;
  return { lo, hi, ticks: ticks(lo, hi).filter((v) => v >= lo && v <= hi) };
}
/** one line from both: every log point and every hand reading, in time order */
export const joinLine = (log: ScrubPoint[], hand: ScrubPoint[]): ScrubPoint[] => [...log, ...hand].sort((a, b) => a.t - b.t);
/** a set point holds until the next one is written: steps, not slopes */
export function steps(set: ScrubPoint[], until: number): ScrubPoint[] {
  const out = set.flatMap((p, i) => (set[i + 1] ? [p, { t: set[i + 1].t, v: p.v }] : [p]));
  const last = set.at(-1); return last && until > last.t ? [...out, { t: until, v: last.v }] : out;
}
const signed = (d: number) => (Math.abs(d) < 0.005 ? '±0' : `${d > 0 ? '▲' : '▼'} ${fmtN(Math.round(Math.abs(d) * 100) / 100)}`);

export default function ParamChart({ p, readings, startAt, endAt = null, byOf, plc = [], onClose }: { p: ChartParam; readings: Reading[]; startAt: string | null; /** the run's end: the log after it (cool-down) is not drawn */ endAt?: string | null; byOf: (r: Reading) => string | null; /** the machine's own log for this parameter */ plc?: PlcPoint[]; onClose: () => void }) {
  const [cursor, setCursor] = useState<number | null>(null);
  const pts = useMemo<Pt[]>(() => {
    const t0 = startAt ? Date.parse(startAt) : readings[0] ? Date.parse(readings[0].taken_at) : plc[0] ? Date.parse(plc[0].at) : 0;
    return readings.flatMap((r) => { const v = num(r[p.key]); if (v === null) return [];
      return [{ at: r.taken_at, h: (Date.parse(r.taken_at) - t0) / 3_600_000, v, s: p.set ? num(r[p.set]) : null, by: byOf(r) }]; });
  }, [readings, p, startAt, byOf, plc]);
  // the machine's log inside the run only: the pump-down before and the cool-down after would flatten what matters
  const logPts = useMemo<ScrubPoint[]>(() => { const a = startAt ? Date.parse(startAt) : -Infinity, b = endAt ? Date.parse(endAt) : Infinity;
    return plc.map((x) => ({ t: Date.parse(x.at), v: x.avg, min: x.min, max: x.max, hour: x.hour, recipe: x.recipe })).filter((x) => x.t >= a && x.t <= b); }, [plc, startAt, endAt]);
  const base = startAt ? Date.parse(startAt) : logPts[0]?.t ?? (readings[0] ? Date.parse(readings[0].taken_at) : 0);   // run hour 0
  const ms = (h: number) => base + h * 3_600_000; const hourOf = (t: number) => (t - base) / 3_600_000;
  const W = 360, H = 220, L = 46;
  const hand: ScrubPoint[] = pts.map((x) => ({ t: Date.parse(x.at), v: x.v }));
  const setPts: ScrubPoint[] = pts.flatMap((x) => (x.s !== null ? [{ t: Date.parse(x.at), v: x.s }] : []));
  const line = joinLine(logPts, hand);
  const y = fitY([...line.flatMap((x) => (x.hour ? [x.min!, x.max!] : [x.v])), ...setPts.map((x) => x.v)]);
  const hs = line.map((x) => hourOf(x.t)); const hMax = Math.max(1, ...hs); const hMin = Math.min(0, ...hs);
  const xt = ticks(hMin, hMax, 5).filter((h) => h >= hMin && h <= hMax);
  const hasSet = setPts.length > 0;
  const lines: ScrubLine[] = [...(hasSet ? [{ key: 'set', cls: 'text-amber-500', dashed: true, join: true, pts: steps(setPts, ms(hMax)) }] : []),
    { key: logPts.length ? 'log' : 'hand', cls: 'text-sky-600', log: true, join: true, width: 2, pts: line }];
  // what the hairline stands on: the value, the set point then, and the difference
  const at = cursor === null ? null : line.find((x) => x.t === cursor) ?? null;
  const who = at ? pts.find((x) => Date.parse(x.at) === at.t) ?? null : null;
  const setAt = at ? who?.s ?? setPts.filter((x) => x.t <= at.t).at(-1)?.v ?? null : null;
  const prev = at ? hand.filter((x) => x.t < at.t).at(-1)?.v ?? null : null;
  const delta = at ? (setAt !== null ? at.v - setAt : prev !== null ? at.v - prev : null) : null;
  const log = pts.map((x, i) => ({ ...x, d: i ? x.v - pts[i - 1].v : null })).reverse();

  if (typeof document === 'undefined') return null;
  return createPortal(
    <Sheet label={`${p.label} chart`} width="max-w-xl" close={onClose} sub={`${logPts.length ? `Machine log${pts.length ? ` · marks = ${pts.length} hand reading${pts.length > 1 ? 's' : ''}` : ''}` : `${pts.length} readings`} · X = run hours${hasSet ? ' · dashed = set point' : ''}`}
      title={<>{p.label}{p.unit ? <span className="text-sm font-normal text-slate-600"> · {p.unit}</span> : null}</>}
      action={<button type="button" onClick={onClose} aria-label="Close chart" className="press btn-ghost flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl">✕</button>}>
      <div>
        {!line.length ? <p className="p-3 text-sm text-slate-700">No value written for {p.label} in this run.</p> : <>
          <div className="rounded-xl bg-slate-500/5 p-1">
            <ScrubChart label={`${p.label} over the run`} width={W} height={H} pad={L} from={ms(hMin)} to={ms(hMax)} lo={y.lo} hi={y.hi}
              yTicks={y.ticks} fmt={fmtN} xTicks={xt.map((h) => ({ t: ms(h), text: `${Math.round(h)} h` }))} lines={lines} cursor={cursor} onCursor={setCursor} reach={90 * 60_000} touch="none"
              dots={hand.map((d, i) => ({ ...d, title: `${when(pts[i].at)} · ${fmtN(d.v)}` }))} picked={who ? pts.indexOf(who) : null} onDot={(i) => setCursor(hand[i].t)} />
          </div>
          <p data-readout className="mt-2 min-h-10 rounded-xl bg-slate-500/10 px-3 py-2 text-sm tabular-nums text-slate-900" aria-live="polite">
            {at ? <>{when(new Date(at.t).toISOString())} · hour {hourOf(at.t).toFixed(1)} · <b>{fmtN(at.v)}{setAt !== null ? ` / ${fmtN(setAt)}` : ''}{p.unit ? ` ${p.unit}` : ''}</b>{delta !== null ? ` · Δ ${signed(delta)}` : ''}
              {who?.by ? ` · ${who.by}` : who ? ' · hand reading' : ` · ${at.hour ? 'hour average' : 'machine log'}`}{at.hour && at.min !== at.max ? ` · ${fmtN(at.min!)}–${fmtN(at.max!)}` : ''}{at.recipe ? ` · ${at.recipe}` : ''}</>
              : 'Drag across the chart to read any moment.'}</p>
          {log.length > 0 && <><h3 className="mt-3 px-1 text-sm font-semibold text-slate-700">Reading log · newest first</h3>
          <ul className="mt-1 divide-y divide-slate-500/10 text-sm">
            {log.map((x, i) => <li key={x.at + i} className="grid grid-cols-[1fr_auto_4rem] items-center gap-2 py-2">
              <span className="min-w-0 text-xs text-slate-600"><span className="block tabular-nums">{when(x.at)}</span>{x.by && <span className="block truncate">{x.by}</span>}</span>
              <span className="text-right font-semibold tabular-nums">{fmtN(x.v)}{x.s !== null ? <span className="block text-xs font-normal text-slate-600">set {fmtN(x.s)}</span> : null}</span>
              <span className={`text-right text-xs tabular-nums ${x.d ? (x.d > 0 ? 'text-emerald-800' : 'text-amber-800') : 'text-slate-500'}`}>{x.d === null ? 'first' : x.d === 0 ? '±0' : `${x.d > 0 ? '▲' : '▼'} ${fmtN(Math.abs(x.d))}`}</span></li>)}
          </ul></>}</>}
      </div>
    </Sheet>, document.body);
}
