'use client';
// Detailed parameter chart (owner 20-12-2026): tap a parameter row on /machine → Parameters to see the whole run at full size:
// labelled Y values, run hours on X, the set point next to the actual where there is one, tap a point for its time / value / who,
// and a newest-first reading log under it (time, value, change, operator).
// 0200 (owner 29-12-2026): on a connected machine the line is the machine's own log (hours older than 48 h with a light min-max
// band, the minutes after), and what a person wrote by hand is a dot on top. Without a log it is the hand readings as before.
import Sheet from '@/components/ui/Sheet';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { fmtN, num, type Reading } from '@/lib/runInsight';
import { type PlcPoint } from '@/lib/plcSeries';
import ScrubChart, { type ScrubLine } from './ScrubChart';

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

export default function ParamChart({ p, readings, startAt, byOf, plc = [], onClose }: { p: ChartParam; readings: Reading[]; startAt: string | null; byOf: (r: Reading) => string | null; /** the machine's own log for this parameter */ plc?: PlcPoint[]; onClose: () => void }) {
  const [sel, setSel] = useState<number | null>(null); const [cursor, setCursor] = useState<number | null>(null);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const pts = useMemo<Pt[]>(() => {
    const t0 = startAt ? Date.parse(startAt) : readings[0] ? Date.parse(readings[0].taken_at) : plc[0] ? Date.parse(plc[0].at) : 0;
    return readings.flatMap((r) => { const v = num(r[p.key]); if (v === null) return [];
      return [{ at: r.taken_at, h: (Date.parse(r.taken_at) - t0) / 3_600_000, v, s: p.set ? num(r[p.set]) : null, by: byOf(r) }]; });
  }, [readings, p, startAt, byOf, plc]);
  const log0 = startAt ? Date.parse(startAt) : plc[0] ? Date.parse(plc[0].at) : 0;
  const line_ = useMemo(() => plc.map((x) => ({ ...x, h: (Date.parse(x.at) - log0) / 3_600_000 })), [plc, log0]);
  const W = 360, H = 220, L = 46;
  const all = [...pts.flatMap((x) => (x.s !== null ? [x.v, x.s] : [x.v])), ...line_.flatMap((x) => (x.hour ? [x.min, x.max] : [x.avg]))];
  const yt = all.length ? ticks(Math.min(...all), Math.max(...all)) : [0, 1];
  const hs = [...pts.map((x) => x.h), ...line_.map((x) => x.h)];
  const y0 = yt[0], y1 = yt.at(-1)!; const hMax = Math.max(1, ...hs); const hMin = Math.min(0, ...hs);
  const logPts = line_.map((x) => ({ t: Date.parse(x.at), v: x.avg, min: x.min, max: x.max, hour: x.hour, recipe: x.recipe }));
  const t = cursor !== null && line_.length ? line_[logPts.reduce((best, x, i) => (Math.abs(x.t - cursor) < Math.abs(logPts[best].t - cursor) ? i : best), 0)] : null;
  const xt = ticks(hMin, hMax, 5).filter((h) => h >= hMin && h <= hMax);
  const base = log0 || (readings[0] ? Date.parse(readings[0].taken_at) : 0); const ms = (h: number) => base + h * 3_600_000;   // run hour 0
  const hand = (f: (x: Pt) => number | null) => pts.filter((x) => f(x) !== null).map((x) => ({ t: Date.parse(x.at), v: f(x)! }));
  const hasSet = pts.some((x) => x.s !== null);
  const lines: ScrubLine[] = [...(hasSet ? [{ key: 'set', cls: 'text-amber-500', dashed: true, pts: hand((x) => x.s) }] : []),
    line_.length ? { key: 'log', cls: 'text-sky-600', log: true, pts: logPts } : { key: 'hand', cls: 'text-sky-600', width: 2, pts: hand((x) => x.v) }];
  // without the machine's log the hairline stands on a hand reading, and its words show below
  const scrub = (c: number | null) => { setCursor(c); setSel(c !== null && !line_.length ? hand((x) => x.v).findIndex((p) => p.t === c) : null); };
  const s = sel !== null ? pts[sel] : null;
  const log = pts.map((x, i) => ({ ...x, d: i ? x.v - pts[i - 1].v : null })).reverse();

  if (typeof document === 'undefined') return null;
  return createPortal(
    <Sheet label={`${p.label} chart`} width="max-w-xl" close={onClose} sub={`${line_.length ? `Machine log${pts.length ? ` · dots = ${pts.length} hand reading${pts.length > 1 ? 's' : ''}` : ''}` : `${pts.length} readings`} · X = run hours${hasSet ? ' · dashed = set point' : ''}`}
      title={<>{p.label}{p.unit ? <span className="text-sm font-normal text-slate-600"> · {p.unit}</span> : null}</>}
      action={<button type="button" onClick={onClose} aria-label="Close chart" className="press btn-ghost flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl">✕</button>}>
      <div>
        {pts.length < 1 && !line_.length ? <p className="p-3 text-sm text-slate-700">No value written for {p.label} in this run.</p> : <>
          <div className="rounded-xl bg-slate-500/5 p-1">
            <ScrubChart label={`${p.label} over the run`} width={W} height={H} pad={L} from={ms(hMin)} to={ms(hMax)} lo={y0} hi={y1}
              yTicks={yt} fmt={fmtN} xTicks={xt.map((h) => ({ t: ms(h), text: `${Math.round(h)} h` }))} lines={lines} cursor={cursor} onCursor={scrub} reach={90 * 60_000}
              dots={line_.length ? hand((x) => x.v).map((d, i) => ({ ...d, title: `${when(pts[i].at)} · ${fmtN(d.v)}` })) : []} picked={sel} onDot={(i) => { setSel(sel === i ? null : i); setCursor(null); }} />
          </div>
          <p data-readout className="mt-2 min-h-10 rounded-xl bg-slate-500/10 px-3 py-2 text-sm text-slate-900" aria-live="polite">
            {t ? <><b className="tabular-nums">{fmtN(t.avg)}{p.unit ? ` ${p.unit}` : ''}</b>{t.min !== t.max ? ` · ${fmtN(t.min)}–${fmtN(t.max)}` : ''} · {when(t.at)} · hour {t.h.toFixed(1)} · {t.hour ? 'hour average' : 'machine log'}{t.recipe ? ` · ${t.recipe}` : ''}</>
              : s ? <><b className="tabular-nums">{fmtN(s.v)}{p.unit ? ` ${p.unit}` : ''}</b>{s.s !== null ? ` · set ${fmtN(s.s)}` : ''} · {when(s.at)} · hour {s.h.toFixed(1)}{s.by ? ` · ${s.by}` : ''}</> : line_.length ? 'Drag across the chart to read any moment; a dot is a hand reading.' : 'Drag across the chart to see a time, a value and who wrote it.'}</p>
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
