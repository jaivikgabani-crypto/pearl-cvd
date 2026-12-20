'use client';
// Detailed parameter chart (owner 20-12-2026): tap a parameter row on /machine → Parameters to see the whole run at full size:
// labelled Y values, run hours on X, the set point next to the actual where there is one, tap a point for its time / value / who,
// and a newest-first reading log under it (time, value, change, operator).
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { fmtN, num, type Reading } from '@/lib/runInsight';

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

export default function ParamChart({ p, readings, startAt, byOf, onClose }: { p: ChartParam; readings: Reading[]; startAt: string | null; byOf: (r: Reading) => string | null; onClose: () => void }) {
  const [sel, setSel] = useState<number | null>(null);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const pts = useMemo<Pt[]>(() => {
    const t0 = startAt ? Date.parse(startAt) : readings[0] ? Date.parse(readings[0].taken_at) : 0;
    return readings.flatMap((r) => { const v = num(r[p.key]); if (v === null) return [];
      return [{ at: r.taken_at, h: (Date.parse(r.taken_at) - t0) / 3_600_000, v, s: p.set ? num(r[p.set]) : null, by: byOf(r) }]; });
  }, [readings, p, startAt, byOf]);
  const W = 360, H = 220, L = 46, R = 10, T = 12, B = 30;
  const all = pts.flatMap((x) => (x.s !== null ? [x.v, x.s] : [x.v]));
  const yt = all.length ? ticks(Math.min(...all), Math.max(...all)) : [0, 1];
  const y0 = yt[0], y1 = yt.at(-1)!; const hMax = Math.max(1, ...pts.map((x) => x.h)); const hMin = Math.min(0, ...pts.map((x) => x.h));
  const X = (h: number) => L + ((h - hMin) / (hMax - hMin || 1)) * (W - L - R);
  const Y = (v: number) => T + (1 - (v - y0) / (y1 - y0 || 1)) * (H - T - B);
  const xt = ticks(hMin, hMax, 5).filter((h) => h >= hMin && h <= hMax);
  const line = (f: (x: Pt) => number | null) => pts.filter((x) => f(x) !== null).map((x) => `${X(x.h).toFixed(1)},${Y(f(x)!).toFixed(1)}`).join(' ');
  const hasSet = pts.some((x) => x.s !== null);
  const s = sel !== null ? pts[sel] : null;
  const log = pts.map((x, i) => ({ ...x, d: i ? x.v - pts[i - 1].v : null })).reverse();

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`${p.label} chart`} className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div className="surface max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl p-4 sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-start gap-2">
          <div className="min-w-0 flex-1"><h2 className="text-lg font-semibold">{p.label}{p.unit ? <span className="text-sm font-normal text-slate-600"> · {p.unit}</span> : null}</h2>
            <p className="text-xs text-slate-600">{pts.length} readings · X = run hours{hasSet ? ' · dashed = set point' : ''}</p></div>
          <button type="button" onClick={onClose} aria-label="Close chart" className="flex h-11 w-11 items-center justify-center rounded-full text-xl text-slate-600 hover:bg-slate-100">✕</button>
        </div>
        {pts.length < 1 ? <p className="p-3 text-sm text-slate-700">No value written for {p.label} in this run.</p> : <>
          <div className="rounded-xl bg-slate-500/5 p-1">
            <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full touch-manipulation" role="img" aria-label={`${p.label} over the run`}>
              {yt.map((v) => <g key={`y${v}`}><line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} className="text-slate-400" stroke="currentColor" strokeOpacity={0.25} />
                <text x={L - 4} y={Y(v) + 3} textAnchor="end" fontSize={10} className="fill-slate-600">{fmtN(v)}</text></g>)}
              {xt.map((h) => <text key={`x${h}`} x={X(h)} y={H - B + 14} textAnchor="middle" fontSize={10} className="fill-slate-600">{Math.round(h)} h</text>)}
              {hasSet && <polyline points={line((x) => x.s)} fill="none" className="text-amber-500" stroke="currentColor" strokeWidth={1.6} strokeDasharray="5 4" />}
              <polyline points={line((x) => x.v)} fill="none" className="text-sky-600" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" />
              {pts.map((x, i) => <circle key={x.at + i} cx={X(x.h)} cy={Y(x.v)} r={sel === i ? 5.5 : 3.2} className={sel === i ? 'text-sky-800' : 'text-sky-600'} fill="currentColor"
                onClick={() => setSel(sel === i ? null : i)} onMouseEnter={() => setSel(i)} style={{ cursor: 'pointer' }}><title>{`${when(x.at)} · ${fmtN(x.v)}`}</title></circle>)}
              {s && <line x1={X(s.h)} x2={X(s.h)} y1={T} y2={H - B} className="text-sky-800" stroke="currentColor" strokeOpacity={0.4} />}
            </svg>
          </div>
          <p className="mt-2 min-h-10 rounded-xl bg-sky-500/10 px-3 py-2 text-sm text-sky-900" aria-live="polite">
            {s ? <><b className="tabular-nums">{fmtN(s.v)}{p.unit ? ` ${p.unit}` : ''}</b>{s.s !== null ? ` · set ${fmtN(s.s)}` : ''} · {when(s.at)} · hour {s.h.toFixed(1)}{s.by ? ` · ${s.by}` : ''}</> : 'Tap a point to see its time, value and who wrote it.'}</p>
          <h3 className="mt-3 px-1 text-sm font-semibold text-slate-700">Reading log · newest first</h3>
          <ul className="mt-1 divide-y divide-slate-500/10 text-sm">
            {log.map((x, i) => <li key={x.at + i} className="grid grid-cols-[1fr_auto_4rem] items-center gap-2 py-2">
              <span className="min-w-0 text-xs text-slate-600"><span className="block tabular-nums">{when(x.at)}</span>{x.by && <span className="block truncate">{x.by}</span>}</span>
              <span className="text-right font-semibold tabular-nums">{fmtN(x.v)}{x.s !== null ? <span className="block text-xs font-normal text-slate-600">set {fmtN(x.s)}</span> : null}</span>
              <span className={`text-right text-xs tabular-nums ${x.d ? (x.d > 0 ? 'text-emerald-800' : 'text-amber-800') : 'text-slate-500'}`}>{x.d === null ? 'first' : x.d === 0 ? '±0' : `${x.d > 0 ? '▲' : '▼'} ${fmtN(Math.abs(x.d))}`}</span></li>)}
          </ul></>}
      </div>
    </div>, document.body);
}
