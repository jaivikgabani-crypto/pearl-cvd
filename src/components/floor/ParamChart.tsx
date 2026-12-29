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
import { type PlcPoint, stretches } from '@/lib/plcSeries';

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
  const [sel, setSel] = useState<number | null>(null); const [at, setAt] = useState<number | null>(null);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const pts = useMemo<Pt[]>(() => {
    const t0 = startAt ? Date.parse(startAt) : readings[0] ? Date.parse(readings[0].taken_at) : plc[0] ? Date.parse(plc[0].at) : 0;
    return readings.flatMap((r) => { const v = num(r[p.key]); if (v === null) return [];
      return [{ at: r.taken_at, h: (Date.parse(r.taken_at) - t0) / 3_600_000, v, s: p.set ? num(r[p.set]) : null, by: byOf(r) }]; });
  }, [readings, p, startAt, byOf, plc]);
  const log0 = startAt ? Date.parse(startAt) : plc[0] ? Date.parse(plc[0].at) : 0;
  const line_ = useMemo(() => plc.map((x) => ({ ...x, h: (Date.parse(x.at) - log0) / 3_600_000 })), [plc, log0]);
  const W = 360, H = 220, L = 46, R = 10, T = 12, B = 30;
  const all = [...pts.flatMap((x) => (x.s !== null ? [x.v, x.s] : [x.v])), ...line_.flatMap((x) => (x.hour ? [x.min, x.max] : [x.avg]))];
  const yt = all.length ? ticks(Math.min(...all), Math.max(...all)) : [0, 1];
  const hs = [...pts.map((x) => x.h), ...line_.map((x) => x.h)];
  const y0 = yt[0], y1 = yt.at(-1)!; const hMax = Math.max(1, ...hs); const hMin = Math.min(0, ...hs);
  const xy = (h: number, v: number) => `${X(h).toFixed(1)},${Y(v).toFixed(1)}`;
  const t = at !== null ? line_[at] : null;
  // a tap on the machine's line: the nearest point in time
  const pick = (e: React.PointerEvent<SVGSVGElement>) => { if (!line_.length) return; const r = e.currentTarget.getBoundingClientRect(); const h = hMin + ((((e.clientX - r.left) / r.width) * W - L) / (W - L - R)) * (hMax - hMin);
    setAt(line_.reduce((best, x, i) => (Math.abs(x.h - h) < Math.abs(line_[best].h - h) ? i : best), 0)); setSel(null); };
  const X = (h: number) => L + ((h - hMin) / (hMax - hMin || 1)) * (W - L - R);
  const Y = (v: number) => T + (1 - (v - y0) / (y1 - y0 || 1)) * (H - T - B);
  const xt = ticks(hMin, hMax, 5).filter((h) => h >= hMin && h <= hMax);
  const line = (f: (x: Pt) => number | null) => pts.filter((x) => f(x) !== null).map((x) => `${X(x.h).toFixed(1)},${Y(f(x)!).toFixed(1)}`).join(' ');
  const hasSet = pts.some((x) => x.s !== null);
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
            <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full touch-manipulation" role="img" aria-label={`${p.label} over the run`} onPointerDown={pick}>
              {yt.map((v) => <g key={`y${v}`}><line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} className="text-slate-400" stroke="currentColor" strokeOpacity={0.25} />
                <text x={L - 4} y={Y(v) + 3} textAnchor="end" fontSize={10} className="fill-slate-600">{fmtN(v)}</text></g>)}
              {xt.map((h) => <text key={`x${h}`} x={X(h)} y={H - B + 14} textAnchor="middle" fontSize={10} className="fill-slate-600">{Math.round(h)} h</text>)}
              {hasSet && <polyline points={line((x) => x.s)} fill="none" className="text-amber-500" stroke="currentColor" strokeWidth={1.6} strokeDasharray="5 4" />}
              {stretches(line_.filter((x) => x.hour)).map((g) => <polygon key={`b${g[0].at}`} data-band points={[...g.map((x) => xy(x.h, x.max)), ...[...g].reverse().map((x) => xy(x.h, x.min))].join(' ')} className="text-sky-600" fill="currentColor" fillOpacity={0.16} stroke="currentColor" strokeWidth={0} />)}
              {stretches(line_).map((g) => <polyline key={`l${g[0].at}`} data-log points={g.map((x) => xy(x.h, x.avg)).join(' ')} fill="none" className="text-sky-600" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round" />)}
              {t && <><line x1={X(t.h)} x2={X(t.h)} y1={T} y2={H - B} className="text-sky-800" stroke="currentColor" strokeOpacity={0.4} /><circle cx={X(t.h)} cy={Y(t.avg)} r={3.6} className="text-sky-800" fill="currentColor" /></>}
              {!line_.length && <polyline points={line((x) => x.v)} fill="none" className="text-sky-600" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" />}
              {pts.map((x, i) => <circle key={x.at + i} data-hand cx={X(x.h)} cy={Y(x.v)} r={sel === i ? 5.5 : line_.length ? 3.8 : 3.2} className={line_.length ? 'text-violet-600' : sel === i ? 'text-sky-800' : 'text-sky-600'} fill="currentColor"
                stroke={line_.length ? 'var(--color-white)' : undefined} strokeWidth={line_.length ? 1.4 : undefined} onPointerDown={(e) => e.stopPropagation()} onClick={() => { setSel(sel === i ? null : i); setAt(null); }} onMouseEnter={() => { setSel(i); setAt(null); }} style={{ cursor: 'pointer' }}><title>{`${when(x.at)} · ${fmtN(x.v)}`}</title></circle>)}
              {s && <line x1={X(s.h)} x2={X(s.h)} y1={T} y2={H - B} className="text-sky-800" stroke="currentColor" strokeOpacity={0.4} />}
            </svg>
          </div>
          <p className="mt-2 min-h-10 rounded-xl bg-slate-500/10 px-3 py-2 text-sm text-slate-900" aria-live="polite">
            {t ? <><b className="tabular-nums">{fmtN(t.avg)}{p.unit ? ` ${p.unit}` : ''}</b>{t.min !== t.max ? ` · ${fmtN(t.min)}–${fmtN(t.max)}` : ''} · {when(t.at)} · hour {t.h.toFixed(1)} · {t.hour ? 'hour average' : 'machine log'}</>
              : s ? <><b className="tabular-nums">{fmtN(s.v)}{p.unit ? ` ${p.unit}` : ''}</b>{s.s !== null ? ` · set ${fmtN(s.s)}` : ''} · {when(s.at)} · hour {s.h.toFixed(1)}{s.by ? ` · ${s.by}` : ''}</> : line_.length ? 'Tap the chart to see a value; a dot is a hand reading.' : 'Tap a point to see its time, value and who wrote it.'}</p>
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
