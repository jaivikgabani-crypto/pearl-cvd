'use client';
// From–to slider (owner 02-12-2026): two handles on one track; the picked values are shown above and can also be typed for an exact number.
// The track moves through the stock evenly (stops = values at each percentile), so the common sizes are not squeezed by a few very big pieces.
import { useEffect, useMemo, useState } from 'react';
import { useNumKeys } from '@/lib/numkeys';

export default function RangeSlider({ label, unit, stops: raw, from, to, onChange }:
  { label: string; unit: string; stops: number[]; from: string; to: string; onChange: (from: string, to: string) => void }) {
  const stops = useMemo(() => [...new Set(raw.filter((x) => x != null).map((x) => Math.round(Number(x) * 100) / 100))].sort((a, b) => a - b), [raw]);
  const n = stops.length - 1; const min = stops[0] ?? 0; const max = stops[n] ?? 0;
  const lo = from !== '' && !Number.isNaN(Number(from)) ? Number(from) : min; const hi = to !== '' && !Number.isNaN(Number(to)) ? Number(to) : max;
  // value → slider position (0..n), between stops by straight line
  const pos = (v: number) => { if (v <= min) return 0; if (v >= max) return n; let i = 0; while (stops[i + 1] < v) i++; const a = stops[i], b = stops[i + 1]; return i + (b > a ? (v - a) / (b - a) : 0); };
  const pct = (v: number) => (n > 0 ? (pos(v) / n) * 100 : 0);
  const nk = useNumKeys();
  const [tf, setTf] = useState(from); const [tt, setTt] = useState(to);
  useEffect(() => setTf(from), [from]); useEffect(() => setTt(to), [to]);
  // a handle at the very end means "no limit on that side"
  const set = (a: number, b: number) => onChange(a <= min ? '' : a.toFixed(2), b >= max ? '' : b.toFixed(2));
  const clean = (s: string) => s.replace(',', '.').replace(/[^0-9.]/g, '');
  const box = 'h-10 w-24 rounded-lg border border-slate-300 bg-white px-2 text-center text-base font-semibold tabular-nums';
  const thumb = 'pointer-events-none absolute inset-0 h-full w-full appearance-none bg-transparent [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:h-7 [&::-webkit-slider-thumb]:w-7 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-[var(--ink-1)] [&::-webkit-slider-thumb]:shadow-md [&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:h-7 [&::-moz-range-thumb]:w-7 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-[var(--ink-1)]';
  if (n < 1) return <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-500">All pieces here are {min.toFixed(2)} {unit}.</p>;
  const iLo = Math.round(pos(lo)), iHi = Math.round(pos(hi));
  return (
    <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
      <div className="mb-3 flex items-center justify-between gap-2">
        <input className={box} {...nk} aria-label={`${label} from`} value={tf === '' ? min.toFixed(2) : tf} onFocus={(e) => e.target.select()}
          onChange={(e) => setTf(clean(e.target.value))} onBlur={() => set(tf === '' ? min : Math.min(Number(tf), hi), hi)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
        <span className="text-sm text-slate-500">to · {unit}</span>
        <input className={box} {...nk} aria-label={`${label} to`} value={tt === '' ? max.toFixed(2) : tt} onFocus={(e) => e.target.select()}
          onChange={(e) => setTt(clean(e.target.value))} onBlur={() => set(lo, tt === '' ? max : Math.max(Number(tt), lo))} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
      </div>
      <div className="relative mx-3.5 h-7">
        <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-slate-200" />
        <div className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-[var(--ink-1)]" style={{ left: `${pct(lo)}%`, right: `${100 - pct(hi)}%` }} />
        <input type="range" className={thumb} style={{ zIndex: iLo > n * 0.9 ? 2 : 1 }} min={0} max={n} step={1} value={iLo} aria-label={`${label} from slider`} aria-valuetext={`${lo.toFixed(2)} ${unit}`}
          onChange={(e) => set(stops[Math.min(Number(e.target.value), iHi)], hi)} />
        <input type="range" className={thumb} style={{ zIndex: iLo > n * 0.9 ? 1 : 2 }} min={0} max={n} step={1} value={iHi} aria-label={`${label} to slider`} aria-valuetext={`${hi.toFixed(2)} ${unit}`}
          onChange={(e) => set(lo, stops[Math.max(Number(e.target.value), iLo)])} />
      </div>
      <div className="mt-1 flex justify-between text-xs text-slate-500"><span>{min.toFixed(2)}</span><span>{stops[Math.round(n / 2)].toFixed(2)}</span><span>{max.toFixed(2)}</span></div>
    </div>
  );
}
