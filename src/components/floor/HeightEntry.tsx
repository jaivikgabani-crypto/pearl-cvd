'use client';
// Final heights at the end of a cycle (owner 05-12-2026): one piece at a time instead of every box at once.
// A big box for the current cell (its start height and the growth shown live), Next / Enter moves on,
// and a small holder map shows which cells are done; tap any cell on the map to jump to it.
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { KbBar } from '@/components/FocusBar';
import { centreAboveKeyboard } from '@/lib/focus';
import { useNumKeys } from '@/lib/numkeys';
import StepSaved from '@/components/StepSaved';
import { heightTone, trayAverage } from '@/lib/heightCheck';
import { halfCols, type Layout, placeCells } from '@/lib/layout';
import { type HoldTag, holdText } from '@/lib/hold';
import HoldPick from '@/components/HoldPick';

type C = { cell_no: number; row: number; col: number; x?: number | null; y?: number | null };
const f2 = (v: number) => v.toFixed(2);

export default function HeightEntry({ cells, plot, start, values, onChange, label = 'cell', what = 'Final height', held, onHold, note, noGrow, outliers }:
  { cells: C[]; /** the batch's holder: without it cells saved with no x/y fall back to a square grid */ plot?: { seed_size: number | null; holder_size: number | null; layout?: Layout | null } | null; start: (n: number) => number; values: Record<string, string>; onChange: (cellNo: number, v: string) => void; label?: string;
    /** what is measured, e.g. "Height after polish" */ what?: string;
    /** pieces put on hold (defect / not suited): they need no height (laser / polish receive) */ held?: Record<number, string>; onHold?: (cellNo: number, reason: string | null) => void;
    /** a short note under the current piece, e.g. "both sides · B20001" */ note?: (cellNo: number) => string | null;
    /** laser / polish only take material off (owner 07-12-2026): a height above the start is refused, not shown as growth */ noGrow?: string;
    /** Make Result (owner 20-12-2026): colour each tile against the live average once 3 heights are in; warns, never blocks */ outliers?: boolean }) {
  const order = [...cells].sort((a, b) => a.cell_no - b.cell_no);
  const isDone = (c: C) => !!values[String(c.cell_no)] || !!held?.[c.cell_no];
  const firstEmpty = order.findIndex((c) => !isDone(c));
  const [i, setI] = useState(firstEmpty < 0 ? 0 : firstEmpty); const nk = useNumKeys();
  const ref = useRef<HTMLInputElement>(null); const [typing, setTyping] = useState(false); const [half, setHalf] = useState('');   // "4." reads as empty on an iPhone: the bar keeps showing 4
  // the "taken" note after each Next: stays until the next value is saved, so the operator sees it was taken and a new piece is up
  const [saved, setSaved] = useState<{ n: number; v: string; k: number } | null>(null);
  const cur = order[Math.min(i, order.length - 1)];
  const done = order.filter(isDone).length;
  const [askHold, setAskHold] = useState(false); const [reason, setReason] = useState(''); const [holdAs, setHoldAs] = useState<HoldTag | null>(null);   // OK or REJECT (owner 24-12-2026)
  const allDone = done === order.length;
  useEffect(() => { setHalf(''); ref.current?.focus({ preventScroll: true }); ref.current?.select(); centreAboveKeyboard(ref.current); }, [i]);
  if (!cur) return null;
  const v = values[String(cur.cell_no)] ?? ''; const s = start(cur.cell_no);
  const growth = v !== '' && Number(v) > 0 ? Number(v) - s : null;
  const curHeld = held?.[cur.cell_no];
  const tooHigh = !!noGrow && growth != null && growth > 0 && s > 0;
  const next = () => { if (tooHigh) return; if (v !== '' && Number(v) > 0) { setSaved({ n: cur.cell_no, v, k: Date.now() }); try { navigator.vibrate?.(15); } catch { /* not supported */ } } setAskHold(false); const n = order.findIndex((c, k) => k > i && !isDone(c)); setI(n >= 0 ? n : Math.min(i + 1, order.length - 1)); if (i === order.length - 1) ref.current?.blur(); };

  // holder map: rows × cols of the layout
  // the places as they were plotted (owner 27-12-2026): the same rows the holder plot shows, not a fixed grid
  const spots = plot ? placeCells(order, plot).cells : order; const map = halfCols(spots);
  const hs = order.map((c) => Number(values[String(c.cell_no)])).filter((x) => x > 0);
  const lower = noGrow ? [] : order.filter((c) => { const x = Number(values[String(c.cell_no)]); return x > 0 && x < start(c.cell_no); });
  const avgRef = outliers ? trayAverage(hs) : null;
  const toneOf = (c: C) => (avgRef == null || held?.[c.cell_no] ? null : heightTone(Number(values[String(c.cell_no)]), start(c.cell_no), avgRef));
  const reds = avgRef == null ? [] : order.filter((c) => toneOf(c) === 'red');
  const higher = !noGrow ? [] : order.filter((c) => { const x = Number(values[String(c.cell_no)]), st = start(c.cell_no); return x > 0 && st > 0 && x > st && !held?.[c.cell_no]; });

  return (
    <div className="space-y-3" aria-label="Final heights" data-no-ack>
      {/* while typing (22-12-2026): which cell this is and what is typed, just above the keyboard, with the moves within reach of the thumb */}
      {typing && createPortal(<KbBar field={`${label === 'piece' ? 'Piece' : 'Cell'} #${cur.cell_no}`} context={`${done}/${order.length} done`} value={v || half} unit="mm" was={s > 0 ? `start ${f2(s)}` : undefined} first={i === 0} last={i === order.length - 1}
        prev={() => setI(Math.max(0, i - 1))} next={next} done={() => ref.current?.blur()} prevLabel={`Previous ${label}`} />, document.body)}
      <div className="flex items-baseline justify-between text-sm font-medium">
        <span>{what} per {label}</span>
        <span className={allDone ? 'font-semibold text-emerald-700' : 'text-slate-600'}>{done} of {order.length} done</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-600 transition-all" style={{ width: `${(done / order.length) * 100}%` }} /></div>

      <div className="flex h-8 items-center">{saved && <StepSaved k={saved.k} text={`${label === 'piece' ? 'Piece' : 'Cell'} ${saved.n} saved · ${saved.v} mm`} />}</div>

      <div data-kb-block className="kb-entry flex flex-col gap-3">
      {/* holder map: green = entered, blue ring = now, tap to jump. Under the box; above it and smaller while the keyboard is up, so the place of the
          piece is always seen (owner 27-12-2026, .kb-entry in globals.css) */}
      <div className="kb-map order-last mx-auto grid w-full max-w-[340px] gap-1" style={{ gridTemplateColumns: `repeat(${map.cols}, minmax(0, 1fr))`, '--map-ratio': map.cols / 2 / map.rows } as CSSProperties} aria-label="Holder map">
        {order.map((c) => {
          const val = values[String(c.cell_no)]; const isCur = c === cur; const just = saved?.n === c.cell_no; const h = held?.[c.cell_no]; const low = lower.includes(c); const high = higher.includes(c); const tone = toneOf(c);
          return (
            <button key={c.cell_no} type="button" style={map.at(spots[order.indexOf(c)])} onMouseDown={(e) => { if (typing) e.preventDefault(); }} onClick={() => setI(order.indexOf(c))} aria-label={`Go to ${label} ${c.cell_no}${val ? `, ${val} mm` : ''}`}
              className={`@container flex aspect-square flex-col items-center justify-center rounded-md text-[10px] font-semibold leading-tight tabular-nums
                ${isCur ? 'ring-2 ring-sky-500 ring-offset-1' : ''} ${just ? 'animate-pulse' : ''} ${h ? 'bg-slate-300 text-slate-700' : val && tone ? (tone === 'red' ? 'bg-red-100 text-red-800 ring-2 ring-red-500' : tone === 'amber' ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-900') : val ? (high ? 'bg-red-100 text-red-800' : low ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-900') : 'bg-white text-slate-500 ring-1 ring-slate-200'}`}>
              <span>{c.cell_no}</span>{h ? <span className="kb-val text-[9px] font-normal">hold</span> : val && <span className="kb-val text-[9px] font-normal">{val}</span>}
            </button>);
        })}
      </div>
      {/* the one box to type in */}
      {/* only the title slides in; the box itself stays, or an iPhone closes the keyboard between two cells (22-12-2026) */}
      <div className="kb-box rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200">
        <div key={cur.cell_no} className="flex animate-[slidein_.25s_ease-out] items-baseline justify-between">
          <span className="text-lg font-bold"><span className="text-sm font-medium text-slate-500">Entering </span>{label} {cur.cell_no}</span>
          <span className="text-sm text-slate-500">start <b className="tabular-nums text-slate-800">{f2(s)}</b> mm</span>
        </div>
        {note?.(cur.cell_no) && <p className="text-sm font-medium text-sky-800">{note(cur.cell_no)}</p>}
        <div className="mt-2 flex items-center rounded-xl border-2 border-sky-500 bg-white">
          <input ref={ref} data-own-enter data-kb-center onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} {...nk} enterKeyHint={i === order.length - 1 ? 'done' : 'next'} aria-label={`${what} ${label} ${cur.cell_no}`}
            value={v} onChange={(e) => { setHalf(e.target.validity.badInput ? v || half : ''); onChange(cur.cell_no, e.target.value.replace(',', '.').replace(/[^0-9.]/g, '')); }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); next(); } }}
            className="h-16 w-full min-w-0 rounded-xl px-4 text-3xl font-bold tabular-nums outline-none" placeholder="0.00" />
          <span className="pr-4 text-lg text-slate-500">mm</span>
        </div>
        <div className="mt-2 flex h-7 items-center">
          {growth != null && (noGrow
            ? <span role={tooHigh ? 'alert' : undefined} className={`text-sm tabular-nums ${tooHigh ? 'font-semibold text-red-600' : 'text-slate-600'}`}>{tooHigh ? `Higher than before (${f2(s)} mm). ${noGrow} cannot add height: measure again.` : growth === 0 ? 'Same as before' : `Down ${f2(-growth)} mm`}</span>
            : <span className={`text-sm tabular-nums ${growth < 0 ? 'font-semibold text-amber-700' : 'text-slate-600'}`}>{growth < 0 ? `Lower than start by ${f2(-growth)} mm — please check` : `Grew +${f2(growth)} mm`}</span>)}
        </div>
        <div className="kb-off mt-2 grid grid-cols-[1fr_2fr] gap-2">
          <button type="button" onClick={() => setI(Math.max(0, i - 1))} disabled={i === 0} className="h-12 rounded-xl border border-slate-300 bg-white font-semibold disabled:opacity-40">← Back</button>
          <button type="button" onClick={next} className="h-12 rounded-xl bg-slate-900 font-semibold text-white">{allDone && i === order.length - 1 ? 'Done' : 'Next →'}</button>
        </div>
        {onHold && (curHeld
          ? <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-slate-200 px-3 py-2 text-sm"><span>On hold · {curHeld}</span>
              <button type="button" onClick={() => onHold(cur.cell_no, null)} className="font-semibold underline">Take off hold</button></div>
          : askHold
            ? <div className="mt-2 space-y-2"><HoldPick value={holdAs} onChange={setHoldAs} label={`Held ${label} ${cur.cell_no} is`} />
                <div className="flex gap-2"><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why? (crack, height…)" aria-label="Hold reason"
                className="h-11 min-w-0 flex-1 rounded-xl border border-slate-300 px-3" />
                <button type="button" disabled={!holdAs} onClick={() => { if (!holdAs) return; onHold(cur.cell_no, holdText(holdAs, reason.trim() || 'Not suited')); setReason(''); setHoldAs(null); next(); }} className="h-11 rounded-xl bg-amber-700 px-3 font-semibold text-white disabled:opacity-40">Hold</button></div></div>
            : <button type="button" onClick={() => { setHoldAs(null); setAskHold(true); }} className="mt-2 text-sm font-medium text-amber-700 underline">Hold this {label} (defect / not suited)</button>)}
      </div>

      </div>
      {hs.length > 1 && <p className="text-center text-sm text-slate-600">Average <b>{f2(hs.reduce((a, b) => a + b, 0) / hs.length)}</b> mm · {f2(Math.min(...hs))} – {f2(Math.max(...hs))}</p>}
      {reds.length > 0 && <p className="text-sm font-semibold text-red-700" role="status">Check outlier: {reds.map((c) => `#${c.cell_no}`).join(', ')} (over 40 % or 0.50 mm off the {f2(avgRef!)} mm average · measure again; Save still works)</p>}
      {avgRef != null && <p className="text-center text-xs text-slate-500">Green within ±25 % · amber below start or 25–40 % off · red over 40 % off</p>}
      {higher.length > 0 && <p className="text-sm font-medium text-red-600">Higher than before: {label} {higher.map((c) => c.cell_no).join(', ')}. {noGrow} cannot add height: measure again.</p>}
      {lower.length > 0 && <p className="text-sm text-amber-700">Lower than start: {label} {lower.map((c) => c.cell_no).join(', ')} (allowed, please check).</p>}
    </div>);
}
