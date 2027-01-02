'use client';
// The one chart a finger can scrub (0201, owner 30-12-2026): the Run Feed's sheets and the Parameters chart. Plain SVG and pointer
// events. Drag sideways (or hover with a mouse) to move the hairline; an up-and-down swipe still scrolls the page (touch-action: pan-y),
// except on the Parameters chart, where the chart keeps the finger (`touch="none"`, owner 02-01-2027).
// Charts that share `cursor` show the same moment together.

export type ScrubPoint = { t: number; v: number; min?: number; max?: number; /** an hourly average */ hour?: boolean; recipe?: string };
export type ScrubLine = { key: string; /** a text colour class: the line is drawn in currentColor */ cls: string; pts: ScrubPoint[]; dashed?: boolean; /** the machine's own log */ log?: boolean; width?: number; /** one unbroken stroke, however far apart its points stand */ join?: boolean };
export type ScrubDot = { t: number; v: number; title: string };
/** an event, as a line down the chart */
export type ScrubMark = { t: number; cls: string; /** one of many: drawn light */ faint?: boolean };

const MIN = 60_000;
/** the point that stands for this moment: the nearest one, unless the log was silent then. `reach`: how far one minute point stands */
export function nearest(pts: ScrubPoint[], t: number, reach = 6 * MIN): ScrubPoint | null {
  let best: ScrubPoint | null = null;
  for (const p of pts) if (!best || Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
  return best && Math.abs(best.t - t) <= (best.hour ? 31 * MIN : reach) ? best : null;
}
/** unbroken stretches: a silence longer than 2 h is not joined over */
const runs = (pts: ScrubPoint[]) => { const out: ScrubPoint[][] = [];
  for (const p of pts) { const g = out.at(-1); if (g && p.t - g.at(-1)!.t <= 120 * MIN) g.push(p); else out.push([p]); } return out; };

export default function ScrubChart({ label, from, to, lines, lo, hi, height = 80, width = 320, pad = 0, shade, cursor, onCursor, reach, yTicks = [], xTicks = [], fmt = String, dots = [], picked = null, onDot, marks = [], touch = 'pan-y' }: {
  label: string; from: number; to: number; lines: ScrubLine[]; lo: number; hi: number; height?: number; width?: number; /** room for the labels, left */ pad?: number;
  /** the event's own window */ shade?: { from: number; to: number }; cursor: number | null; onCursor: (t: number | null) => void; reach?: number;
  yTicks?: number[]; xTicks?: { t: number; text: string }[]; fmt?: (v: number) => string; dots?: ScrubDot[]; picked?: number | null; onDot?: (i: number) => void; marks?: ScrubMark[]; /** 'none': a finger on the chart only scrubs, the page stays */ touch?: 'pan-y' | 'none' }) {
  const R = pad ? 10 : 0, T = pad ? 12 : 4, B = pad ? 30 : 4; const span = to - from || 1;
  const X = (t: number) => pad + ((t - from) / span) * (width - pad - R);
  const Y = (v: number) => T + (1 - (v - lo) / (hi - lo || 1)) * (height - T - B);
  const xy = (t: number, v: number) => `${X(t).toFixed(1)},${Y(v).toFixed(1)}`;
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect(); const t = from + ((((e.clientX - r.left) / r.width) * width - pad) / (width - pad - R)) * span;
    // the hairline stands on a reading, so the time it names is a real one
    let at: number | null = null;
    for (const l of lines) if (!l.dashed) for (const p of l.pts) if (p.t >= from && p.t <= to && (at === null || Math.abs(p.t - t) < Math.abs(at - t))) at = p.t;
    onCursor(at ?? Math.min(to, Math.max(from, t)));
  };
  return <svg viewBox={`0 0 ${width} ${height}`} className="block h-auto w-full select-none" style={{ touchAction: touch }} role="img" aria-label={label}
    onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); move(e); }} onPointerMove={(e) => { if (e.pointerType === 'mouse' || e.buttons) move(e); }}
    onPointerLeave={(e) => { if (e.pointerType === 'mouse' && !e.buttons) onCursor(null); }}>
    {shade && <rect data-window x={X(shade.from)} y={T} width={Math.max(2, X(shade.to) - X(shade.from))} height={height - T - B} className="text-amber-500" fill="currentColor" fillOpacity={0.14} />}
    {yTicks.map((v) => <g key={`y${v}`}><line x1={pad} x2={width - R} y1={Y(v)} y2={Y(v)} className="text-slate-400" stroke="currentColor" strokeOpacity={0.25} />
      <text x={pad - 4} y={Y(v) + 3} textAnchor="end" fontSize={10} className="fill-slate-600">{fmt(v)}</text></g>)}
    {marks.filter((m) => m.t >= from && m.t <= to).map((m, i) => <line key={`m${m.t}-${i}`} data-mark x1={X(m.t)} x2={X(m.t)} y1={T} y2={height - B} className={m.cls} stroke="currentColor" strokeOpacity={m.faint ? 0.3 : 0.75} strokeWidth={m.faint ? 1 : 1.6} />)}
    {xTicks.map((x) => <text key={`x${x.t}`} x={X(x.t)} y={height - B + 14} textAnchor="middle" fontSize={10} className="fill-slate-600">{x.text}</text>)}
    {lines.map((l) => <g key={l.key} className={l.cls}>
      {runs(l.pts.filter((p) => p.hour && p.min !== undefined)).map((g) => <polygon key={`b${g[0].t}`} data-band points={[...g.map((p) => xy(p.t, p.max!)), ...[...g].reverse().map((p) => xy(p.t, p.min!))].join(' ')} fill="currentColor" fillOpacity={0.16} />)}
      {(l.join && l.pts.length ? [l.pts] : runs(l.pts)).map((g) => (g.length > 1 ? <polyline key={g[0].t} {...(l.log ? { 'data-log': true } : {})} points={g.map((p) => xy(p.t, p.v)).join(' ')} fill="none" stroke="currentColor" strokeWidth={l.width ?? 1.6} strokeDasharray={l.dashed ? '5 4' : undefined} strokeLinejoin="round" />
        : <circle key={g[0].t} cx={X(g[0].t)} cy={Y(g[0].v)} r={2} fill="currentColor" />))}</g>)}
    {dots.map((d, i) => <circle key={`${d.t}-${i}`} data-hand cx={X(d.t)} cy={Y(d.v)} r={picked === i ? 4.5 : 2.6} className={lines.find((l) => !l.dashed)?.cls} fill="currentColor" stroke="var(--color-white)" strokeWidth={1}
      onPointerDown={(e) => e.stopPropagation()} onClick={() => onDot?.(i)} style={{ cursor: 'pointer' }}><title>{d.title}</title></circle>)}
    {cursor !== null && cursor >= from && cursor <= to && <g data-cursor className="pointer-events-none text-slate-900">
      <line x1={X(cursor)} x2={X(cursor)} y1={T} y2={height - B} stroke="currentColor" strokeOpacity={0.75} strokeWidth={1} vectorEffect="non-scaling-stroke" />
      {lines.map((l) => { const p = l.dashed ? null : nearest(l.pts, cursor, reach); return p ? <circle key={l.key} cx={X(p.t)} cy={Y(p.v)} r={3.4} className={l.cls} fill="currentColor" /> : null; })}</g>}
  </svg>;
}
