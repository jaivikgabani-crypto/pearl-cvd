'use client';
// Fill the holder place by place (owner 23-12-2026): set the pieces per row (4-6-6-6-6-4), switch places on / off, drag a piece to another
// place (mouse at once, finger after a short press) or tap the piece and then the place; a taken place swaps. The number stays on the
// place, the piece carries its height and size along. Used by Make a batch and Correct layout: one set of rules on both.
import { PeCode } from '@/components/PeCode';
import { type ReactNode, useState } from 'react';
import HolderGrid, { type HolderCell } from '@/components/HolderGrid';
import { fillHolder } from '@/lib/floor';
import { type Layout, movePiece, refitRows, roomForRow, rowRoom, rowSlots, type Slot, slotKey, tightRows } from '@/lib/layout';

type Piece = Slot & { piece_no: string; start_height: number | null; start_width: number | null; start_length?: number | null };
type Snap<T> = { layout: Layout; cells: T[] };

export default function HolderEditor<T extends Piece>({ D, layout, best, cells, onChange, look, onEmpty, picking, label, rowsOpen = false, undo, setUndo }: {
  D: number; layout: Layout; /** rows of the best fit, for "Best fit" */ best?: number[]; cells: T[]; /** layout null = back to the best fit */ onChange: (cells: T[], layout?: Layout | null) => void;
  look: (c: T) => Pick<HolderCell, 'look' | 'style' | 'tag'>; onEmpty?: (s: Slot) => void; picking?: { row: number; col: number } | null; label: string; rowsOpen?: boolean;
  undo: Snap<T> | null; setUndo: (s: Snap<T> | null) => void }) {
  const [rowsOn, setRowsOn] = useState(rowsOpen); const [sel, setSel] = useState<{ row: number; col: number } | null>(null);
  const { rows, size } = layout; const off = new Set(layout.off ?? []);
  const { slots, placed, overflow } = fillHolder(cells, layout);
  const at = (s: { row: number; col: number }) => placed.find((c) => c.row === s.row && c.col === s.col);
  const chosen = sel ? at(sel) : undefined;
  const keep = () => setUndo({ layout, cells });
  const move = (from: { row: number; col: number }, to: Slot) => { keep(); onChange([...movePiece(placed as T[], from, to), ...overflow]); setSel(null); };
  const setRows = (next: number[]) => { keep(); setSel(null);
    const ok = new Set(rowSlots(next, size).map((s) => slotKey(s, next)));
    onChange([...refitRows(placed as T[], rows, next, size), ...overflow], { rows: next, size, off: [...off].filter((k) => ok.has(k)) }); };
  const tap = (c: HolderCell) => {
    const p = at(c);
    if (rowsOn && !p) { const k = slotKey(c, rows); keep(); const n = new Set(off); if (n.has(k)) n.delete(k); else n.add(k); onChange(cells, { rows, size, off: [...n] }); return; }
    if (c.look === 'off') return;
    if (chosen) { if (p === chosen) setSel(null); else move(chosen, c); return; }
    if (p) setSel({ row: c.row, col: c.col }); else onEmpty?.({ row: c.row, col: c.col, x: c.x, y: c.y });
  };
  const mm = (v: number | null | undefined) => (Number(v) > 0 ? String(Number(Number(v).toFixed(2))) : '–');
  const shown: HolderCell[] = rowSlots(rows, size).filter((s) => rowsOn || !off.has(slotKey(s, rows))).map((s) => {
    const no = slots.find((x) => x.row === s.row && x.col === s.col)?.cell_no ?? null; const c = at(s);
    if (off.has(slotKey(s, rows))) return { ...s, no: null, look: 'off', aria: `Row ${s.row}: place switched off` };
    if (!c) return { ...s, no, look: chosen || (picking?.row === s.row && picking.col === s.col) ? 'target' : 'empty', aria: `Empty place ${no}` };
    return { ...s, no, main: Number(c.start_height) > 0 ? Number(c.start_height).toFixed(2) : null, sub: `${mm(c.start_length)}×${mm(c.start_width)}`, ...look(c), sel: c === chosen, grab: true, aria: `Place ${no}: ${c.piece_no}, ${mm(c.start_height)} mm` };
  });
  const tight = tightRows(rows, size, D); const wide = rows.flatMap((n, r) => (n > rowRoom(r, rows.length, size, D).max ? [r + 1] : []));
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="min-w-0 flex-1 text-sm" aria-label="Rows"><b className="tabular-nums">{rows.join('-')}</b> <span className="text-slate-600">· {slots.length} places</span></p>
        {undo && <button type="button" onClick={() => { onChange(undo.cells, undo.layout); setUndo(null); setSel(null); }} className="press min-h-11 rounded-xl px-3 text-sm font-semibold text-sky-700 ring-1 ring-inset ring-slate-300">Undo</button>}
        <button type="button" aria-expanded={rowsOn} onClick={() => { setRowsOn(!rowsOn); setSel(null); }} className={`press min-h-11 rounded-xl px-3 text-sm font-semibold ring-1 ring-inset ${rowsOn ? 'bg-slate-900 text-white ring-slate-900' : 'text-slate-900 ring-slate-300'}`}>{rowsOn ? 'Rows done' : 'Change rows'}</button>
      </div>
      {rowsOn && <div className="space-y-2 rounded-xl bg-slate-500/5 p-3" aria-label="Pieces per row">
        <RowSteps rows={rows} size={size} D={D} onChange={setRows}>
          {best && best.join() !== rows.join() && <button type="button" onClick={() => { keep(); onChange([...refitRows(placed as T[], rows, best, size), ...overflow], null); }} className="press min-h-11 rounded-xl px-3 ring-1 ring-inset ring-slate-300">Best fit {best.join('-')}</button>}
        </RowSteps>
        <p className="text-xs text-slate-600">Tap an empty place on the holder to switch it off or on.</p>
      </div>}
      {wide.length > 0 ? <p role="alert" className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-800">Row {wide.join(', ')} runs off the Ø {D} mm moly: take places out.</p>
        : tight.length > 0 && <p role="status" className="rounded-xl bg-amber-400/15 px-3 py-2 text-sm text-amber-900">Row {tight.join(', ')} reaches over the rim of the Ø {D} mm moly. Check that it really fits.</p>}
      <HolderGrid D={D} size={size} cells={shown} label={label} onTap={tap} onMove={(a, b) => move(a, b)} className="mx-auto w-full max-w-[420px] lg:max-w-[520px]" />
      <div className="min-h-11" aria-live="polite">{chosen ? <div className="flex items-center gap-2 rounded-xl bg-sky-500/10 px-3 py-1 text-sm text-sky-900">
          <p className="min-w-0 flex-1"><b>{chosen.cell_no} · <PeCode no={chosen.piece_no} /></b> · {mm(chosen.start_height)} mm. Tap where it goes; a taken place swaps.</p>
          {onEmpty && <button type="button" onClick={() => { keep(); onChange([...(placed as T[]).filter((c) => c !== chosen), ...overflow]); setSel(null); }} className="press min-h-11 shrink-0 px-2 font-semibold text-red-700">Take out</button>}
          <button type="button" onClick={() => setSel(null)} className="press min-h-11 shrink-0 px-2 font-semibold">Cancel</button></div>
        : placed.length > 0 && <p className="py-2 text-center text-xs text-slate-600"><span className="pointer-coarse:hidden">Drag a piece to move or swap it, or tap it first.</span><span className="hidden pointer-coarse:inline">Hold and drag a piece to move or swap it, or tap it first.</span></p>}</div>
    </div>);
}

/** − / + pieces in each row, + / − a row: the same on every form that sets rows */
export function RowSteps({ rows, size, D, onChange, children }: { rows: number[]; size: number; D: number; onChange: (rows: number[]) => void; children?: ReactNode }) {
  const step = 'press flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-xl font-semibold ring-1 ring-inset ring-slate-300 disabled:opacity-30';
  return <>
    <ul className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">{rows.map((n, r) => { const lim = rowRoom(r, rows.length, size, D);
      return <li key={r} className="flex items-center gap-2 text-sm"><span className="min-w-0 flex-1">Row {r + 1}{n > lim.fit && <span className="block text-xs text-amber-800">over the rim</span>}</span>
        <button type="button" className={step} disabled={n <= 1} aria-label={`Row ${r + 1}: one less`} onClick={() => onChange(rows.map((x, i) => (i === r ? x - 1 : x)))}>−</button>
        <b className="w-7 text-center text-lg tabular-nums">{n}</b>
        <button type="button" className={step} disabled={n >= lim.max} aria-label={`Row ${r + 1}: one more`} onClick={() => onChange(rows.map((x, i) => (i === r ? x + 1 : x)))}>+</button></li>; })}</ul>
    <div className="flex flex-wrap gap-2 text-sm font-semibold">
      <button type="button" disabled={!roomForRow(rows, size, D)} onClick={() => onChange([...rows, Math.max(1, Math.min(rows[rows.length - 1] ?? 1, rowRoom(rows.length, rows.length + 1, size, D).max))])} className="press min-h-11 rounded-xl px-3 ring-1 ring-inset ring-slate-300 disabled:opacity-40">+ Row</button>
      <button type="button" disabled={rows.length <= 1} onClick={() => onChange(rows.slice(0, -1))} className="press min-h-11 rounded-xl px-3 ring-1 ring-inset ring-slate-300 disabled:opacity-40">− Row</button>
      {children}
    </div>
  </>;
}
