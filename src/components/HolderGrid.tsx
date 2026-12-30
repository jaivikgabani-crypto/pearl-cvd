'use client';
// The holder, drawn in mm: one picture for Make a batch, the machine page, Report defect, Start cycle and Correct layout (owner
// 23-12-2026). (L) lower side on top, (F) front at the bottom, as on the paper drawing. Shows only what it is given; every rule is in
// lib/layout. Drag: mouse at once, finger after a short press (so the page still scrolls); no library, pointer events only.
import { type CSSProperties, type PointerEvent as PE, useCallback, useEffect, useRef, useState } from 'react';
import { drawnRadius, type Slot } from '@/lib/layout';
import { useDragPick } from '@/lib/useDragPick';

export type HolderCell = Slot & { /** number of the place */ no?: number | null; /** big line (height) */ main?: string | null; /** small line, on a wide screen only (L × W) */ sub?: string | null;
  /** short defect code */ tag?: string | null; look: keyof typeof LOOK; /** the chosen one */ sel?: boolean; /** a piece that is there, though it has no colour yet (look 'empty') */ piece?: boolean; /** can be dragged */ grab?: boolean; aria: string; pressed?: boolean; style?: CSSProperties };
// rect + text, palette classes so both themes read well (owner 12-12-2026)
const LOOK = {
  empty: ['fill-white stroke-slate-400', 'fill-slate-600'], off: ['fill-slate-200/40 stroke-slate-300', 'fill-slate-500'], target: ['fill-amber-300 stroke-amber-600', 'fill-slate-950'],
  clean: ['fill-emerald-500/15 stroke-emerald-600/60', 'fill-slate-900'], amber: ['fill-amber-400/25 stroke-amber-500', 'fill-slate-900'], red: ['fill-red-500/20 stroke-red-500', 'fill-slate-900'],
  held: ['fill-slate-300/60 stroke-red-400', 'fill-red-800'], added: ['fill-emerald-600 stroke-emerald-700', 'fill-white'],
  newRed: ['fill-red-600 stroke-red-700', 'fill-white'], newAmber: ['fill-amber-500 stroke-amber-600', 'fill-slate-950'],
  seed: ['fill-sky-700 stroke-slate-500', 'fill-white'], block: ['fill-emerald-500/20 stroke-emerald-700/60', 'fill-slate-900'],
} as const;
const PRESS_MS = 260;

export default function HolderGrid({ D, size, cells, label, onTap, onMove, pickDrag, mini, className, known = true }: { /** holder Ø, mm: the real one */ D: number; /** false: no Ø saved, the circle is only round the pieces */ known?: boolean; /** seed size, mm */ size: number; cells: HolderCell[]; label: string;
  onTap?: (c: HolderCell) => void; onMove?: (from: HolderCell, to: HolderCell) => void; /** several pieces are ticked: tap one or drag across them. Never with onMove */ pickDrag?: { picked: number[]; set: (nos: number[]) => void }; /** small copy: numbers only, no sides written */ mini?: boolean; className?: string }) {
  const svg = useRef<SVGSVGElement>(null);
  // the tiles that can be ticked: places with a piece on them
  const keyOf = (c: HolderCell) => (pickDrag && !mini && c.piece && c.no != null ? String(c.no) : undefined);
  const paintBy = useDragPick(cells.map(keyOf).filter((k): k is string => !!k), (pickDrag?.picked ?? []).map(String), (keys) => { navigator.vibrate?.(8); pickDrag?.set(keys.map(Number)); });
  const { attach, bind: paintBind } = paintBy;
  const detach = useRef<(() => void) | undefined>(undefined);
  const setSvg = useCallback((el: SVGSVGElement | null) => { svg.current = el; detach.current?.(); detach.current = attach(el); }, [attach]);
  const [drag, setDrag] = useState<{ from: HolderCell; x: number; y: number; over: HolderCell | null; touch: boolean } | null>(null);
  const live = useRef(drag); const put = (d: typeof drag) => { live.current = d; setDrag(d); };
  const start = useRef<{ c: HolderCell; px: number; py: number; id: number; touch: boolean; t?: ReturnType<typeof setTimeout> } | null>(null); const moved = useRef(false);
  const mm = (e: { clientX: number; clientY: number }) => { const m = svg.current?.getScreenCTM()?.inverse(); if (!m) return { x: 0, y: 0 };
    return { x: m.a * e.clientX + m.c * e.clientY + m.e, y: m.b * e.clientX + m.d * e.clientY + m.f }; };
  const near = (x: number, y: number, not: HolderCell) => { let best: HolderCell | null = null, d = size * 0.75;
    for (const c of cells) { const k = Math.hypot(c.x - x, c.y - y); if (k < d && c.look !== 'off') { best = c; d = k; } } return best && (best.row !== not.row || best.col !== not.col) ? best : null; };
  const lift = (c: HolderCell, p: { x: number; y: number }) => { moved.current = true; put({ from: c, ...p, over: null, touch: true }); };
  const down = (e: PE, c: HolderCell) => {
    moved.current = false; if (!onMove || !c.grab || e.button !== 0) return;
    const touch = e.pointerType !== 'mouse'; const p = mm(e); start.current = { c, px: e.clientX, py: e.clientY, id: e.pointerId, touch };
    if (touch) start.current.t = setTimeout(() => { if (!start.current) return; try { navigator.vibrate?.(12); svg.current?.setPointerCapture(start.current.id); } catch { /* gone */ } lift(c, p); }, PRESS_MS);
  };
  const move = (e: PE) => {
    const s = start.current; if (!s) return; const far = Math.hypot(e.clientX - s.px, e.clientY - s.py);
    if (!live.current) { if (s.touch) { if (far > 8) drop(false); return; } if (far < 4) return; try { svg.current?.setPointerCapture(s.id); } catch { /* gone */ } }
    const p = mm(e); moved.current = true; put({ from: s.c, ...p, over: near(p.x, p.y, s.c), touch: s.touch });
  };
  const drop = (ok: boolean) => { const d = live.current; clearTimeout(start.current?.t); start.current = null; put(null); if (ok && d?.over) onMove?.(d.from, d.over); };
  // while a finger holds a piece the page must not scroll under it (React's own touch handlers cannot stop that)
  useEffect(() => { const el = svg.current; if (!el || !onMove) return; const stop = (e: TouchEvent) => { if (live.current) e.preventDefault(); };
    el.addEventListener('touchmove', stop, { passive: false }); return () => el.removeEventListener('touchmove', stop); }, [onMove]);
  useEffect(() => () => clearTimeout(start.current?.t), []);

  // every piece is drawn inside the moly: when the numbers are tight the whole layout is drawn a little smaller in the circle (owner 24-12-2026)
  const s = size, rim = drawnRadius(cells, s, D), R = rim + 0.6;
  const perRow = [...new Set(cells.map((c) => c.row))].sort((a, b) => a - b).map((r) => cells.filter((c) => c.row === r && c.look !== 'empty' && c.look !== 'off').length).filter(Boolean);
  const tiny = s / (2 * rim) < 0.085;   // over ~11 in a row: the height does not fit any more, the number does
  const square = (c: HolderCell, x: number, y: number, ghost = false) => { const [box, ink] = LOOK[!ghost && drag?.over === c ? 'target' : c.look]; const st = !ghost && drag?.over === c ? undefined : c.style; const w = s * 0.96;
    const two = !!c.main && !tiny && !mini;
    // an empty place is only a square of the moly's grid, never a blank piece (28-12-2026); it lights up and shows + when it can be tapped
    if (c.look === 'empty' && !c.piece && !ghost && drag?.over !== c) { const add = !!onTap && !mini; return <>
      <rect x={x - s / 2} y={y - s / 2} width={s} height={s} strokeWidth={s * 0.018} className={`fill-transparent stroke-slate-300 ${add ? 'group-hover:fill-slate-500/15 group-focus-visible:fill-slate-500/15' : ''}`} />
      {c.sel && <rect x={x - w / 2} y={y - w / 2} width={w} height={w} rx={s * 0.13} strokeWidth={s * 0.11} className="fill-none stroke-sky-500" />}
      {c.no != null && <text x={x} y={y + s * 0.11} textAnchor="middle" fontSize={s * 0.3} className={`fill-slate-500 ${add ? 'group-hover:opacity-0 group-focus-visible:opacity-0' : ''}`}>{c.no}</text>}
      {add && <text x={x} y={y + s * 0.2} textAnchor="middle" fontSize={s * 0.6} aria-hidden className="fill-slate-600 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">+</text>}
    </>; }
    return <>
      <rect x={x - w / 2} y={y - w / 2} width={w} height={w} rx={s * 0.13} strokeWidth={s * 0.035} strokeDasharray={c.look === 'off' ? `${s * 0.1} ${s * 0.1}` : undefined} className={box} style={st} />
      {c.sel && <rect x={x - w / 2} y={y - w / 2} width={w} height={w} rx={s * 0.13} strokeWidth={s * 0.11} className="fill-none stroke-sky-500" />}
      {c.no != null && <text x={x} y={two ? y - s * (c.tag ? 0.12 : 0.02) : y + s * (c.tag && !mini ? 0 : 0.14)} textAnchor="middle" fontSize={s * (two ? 0.34 : 0.4)} fontWeight={700} className={ink} style={st?.color ? { fill: st.color } : undefined}>{c.no}</text>}
      {two && <text x={x} y={y + s * (c.tag ? 0.13 : 0.24)} textAnchor="middle" fontSize={s * 0.24} className={ink} style={st?.color ? { fill: st.color } : undefined}>{c.main}</text>}
      {two && c.sub && !c.tag && <text x={x} y={y + s * 0.43} textAnchor="middle" fontSize={s * 0.17} className={`hidden sm:block ${ink}`} style={st?.color ? { fill: st.color } : undefined}>{c.sub}</text>}
      {c.tag && !mini && <text x={x} y={y + s * 0.39} textAnchor="middle" fontSize={s * 0.25} fontWeight={800} className={c.look === 'red' ? 'fill-red-800' : c.look === 'amber' ? 'fill-amber-900' : ink}>{c.tag}</text>}
    </>; };
  const edge = 'text-center text-xs font-bold tracking-wide text-slate-600';
  return (
    <div className={className}>
      {!mini && <p className={edge} aria-label="Lower side">(L) LOWER</p>}
      <svg ref={setSvg} {...(pickDrag ? paintBind : {})} viewBox={`${-R} ${-R} ${2 * R} ${2 * R}`} role="group" aria-label={label} className="block w-full touch-manipulation select-none [-webkit-touch-callout:none]"
        {...(onMove ? { onPointerMove: move, onPointerUp: () => drop(true), onPointerCancel: () => drop(false) } : {})} onContextMenu={(e) => { if (onMove || pickDrag) e.preventDefault(); }}>
        <circle cx={0} cy={0} r={rim} className="fill-slate-100 stroke-slate-400" strokeWidth={D / 250} strokeDasharray={known ? undefined : `${D / 40} ${D / 40}`} />
        {cells.map((c) => { const k = keyOf(c); const tap = !mini && !!(onTap || k); return (
          // the hit is the square, never a label: a label that changes mid-drag would take the finger's events with it
          <g key={`${c.row}-${c.col}`} data-pick={k} role={tap ? 'button' : 'img'} aria-label={c.aria} aria-pressed={tap ? c.pressed ?? (c.sel || undefined) : undefined} data-cell={c.no ?? ''} tabIndex={tap ? 0 : undefined}
            className={`group outline-none focus-visible:[&>rect]:stroke-sky-500 ${tap ? 'cursor-pointer' : ''} ${k ? 'touch-none [&>text]:pointer-events-none' : ''} ${drag?.from.row === c.row && drag.from.col === c.col ? 'opacity-30' : ''}`}
            onPointerDown={(e) => down(e, c)} onClick={() => { if (moved.current) { moved.current = false; return; } if (k) paintBy.click(k); else onTap?.(c); }}
            onKeyDown={(e) => { if (e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); if (k) { paintBy.typed(); paintBy.click(k); } else onTap?.(c); }}>{square(c, c.x, c.y)}</g>); })}
        {drag && <g className="pointer-events-none opacity-90">{square({ ...drag.from, sel: true }, drag.x, drag.y - (drag.touch ? s * 0.6 : 0), true)}</g>}
      </svg>
      {!mini && <p className={edge} aria-label="Front side">(F) FRONT</p>}
      {!mini && cells.length > 0 && <p className="mt-1 text-center text-xs text-slate-600">{known ? `Moly ${Number(D.toFixed(1))} mm` : 'Moly size not saved'} · pieces {Number(s.toFixed(1))} mm{perRow.length ? ` · rows ${perRow.join('-')}` : ''}</p>}
    </div>);
}
