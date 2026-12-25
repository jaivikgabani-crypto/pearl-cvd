'use client';
// The holder on the machine page (owner 23-12-2026): every piece on its place with its number, start height and what was reported on it in
// this cycle. Tap a piece for its size, weight and history. Everyone sees the same map; the owner only looks (no buttons at all).
// Shift Incharge / Admin: take a wrong defect off the map ("not there", it stays in the history) and correct the layout, both with PIN.
import { PeCode, PeCodes } from '@/components/PeCode';
import { useState } from 'react';
import HolderGrid, { type HolderCell } from '@/components/HolderGrid';
import PlotPhoto from '@/components/PlotPhoto';
import { usePinGate } from '@/components/SignOff';
import { Section } from '@/components/ui';
import { act, type Batch, type Cell, fillHolder, type Floor, type Machine, useFloor } from '@/lib/floor';
import { defectLabel, holderMm, isSerious, type Layout, layoutVer, type PieceState, pieceStates, placeCells, refitRows, rowSlots, rowsOf, type Slot, slotKey, tagText, unplaced } from '@/lib/layout';
import { uuid } from '@/lib/outbox';
import { usePlotUrls } from '@/lib/plots';
import { useSession } from '@/lib/session';
import { isPlainAdmin } from '@/lib/sop';
import { isOwner } from '@/lib/desk';
import HolderEditor from './HolderEditor';

const fmt = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const mm = (v: number | null | undefined) => (Number(v) > 0 ? Number(v).toFixed(2) : '—');
const look = (s?: PieceState): Pick<HolderCell, 'look' | 'tag'> => ({ look: s?.tone ?? 'clean', tag: s?.now.length ? tagText(s.now) : null });

/** what is open on the map; the run page keeps it, so a tapped piece stays open when the run feed arrives */
export type HolderUi = { pick: string | null; fixing: boolean };
export default function HolderMap({ m, ui }: { m: Machine; ui?: [HolderUi, (u: HolderUi) => void] }) {
  const { person, boot } = useSession(); const own = useState<HolderUi>({ pick: null, fixing: false }); const [{ pick, fixing }, set] = ui ?? own;
  const setPick = (x: string | null) => set({ pick: x, fixing }); const setFixing = (x: boolean) => set({ pick, fixing: x });
  const b = m.batch; if (!b?.cells?.length) return null;
  const may = !!person && !isOwner(person, boot) && (person.role === 'supervisor' || isPlainAdmin(person, boot));
  const cyc = m.cycle; const states = pieceStates(cyc); const loose = unplaced(cyc);
  const { cells, size, D, known } = placeCells(b.cells, b);
  const h = (c: Cell) => cyc?.start_heights?.[String(c.cell_no)] ?? b.now_heights?.[String(c.cell_no)] ?? c.start_height;
  const st = (c: Cell) => (c.id ? states.get(c.id) : undefined); const bad = b.cells.filter((c) => st(c)?.now.length);
  const cur = cells.find((c) => String(c.id ?? c.cell_no) === pick);
  if (fixing && may) return <CorrectLayout m={m} b={b} states={states} done={() => setFixing(false)} />;
  return (
    <Section title={`Holder · ${b.cells.length} pcs`}>
      <div className="surface space-y-3 rounded-2xl p-3" aria-label="Holder layout">
        <p className="text-sm">{!cyc ? <span className="text-slate-600">The pieces of this batch, on their places.</span>
          : bad.length ? <><b className="text-slate-900">{bad.length} of {b.cells.length} pieces have a defect</b> <span className="text-slate-600">· tap one to see it</span></>
            : <span className="text-emerald-800">No defect on any piece in this cycle.</span>}</p>
        <HolderGrid D={D} known={known} size={size} label="Holder map" className="mx-auto w-full max-w-[420px] lg:max-w-[520px]" onTap={(c) => { const x = cells.find((k) => k.row === c.row && k.col === c.col)!; const k = String(x.id ?? x.cell_no); setPick(pick === k ? null : k); }}
          cells={cells.map((c) => { const s = st(c); return { row: c.row, col: c.col, x: c.x, y: c.y, no: c.cell_no, main: mm(h(c)), sub: Number(c.start_length) > 0 ? `${Number(c.start_length)}×${Number(c.start_width)}` : null, ...look(s), sel: c === cur,
            aria: `Piece ${c.cell_no}, ${mm(h(c))} mm${s?.now.length ? `, ${s.now.map(defectLabel).join(', ')}` : ''}` }; })} />
        {cur ? <Piece key={pick} c={cur} h={h(cur)} s={st(cur)} may={may && !!cyc} first={(cyc?.cycle_no ?? 1) === 1} close={() => setPick(null)} code={m.code} />
          : cyc && <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-slate-700" aria-label="Colours">
            {([['bg-emerald-500/20 ring-emerald-600/60', 'Clean'], ['bg-amber-400/30 ring-amber-500', 'Defect'], ['bg-red-500/25 ring-red-500', 'Serious: crack, moved, over heat']] as const).map(([c, t]) => <li key={t} className="flex items-center gap-1.5"><span aria-hidden className={`h-3.5 w-3.5 rounded ring-1 ring-inset ${c}`} />{t}</li>)}</ul>}
        {loose.length > 0 && <p className="text-sm text-slate-700"><b>Reported without a piece:</b> {loose.map((x) => `${x.text} (${fmt(x.at)}${x.by ? `, ${x.by}` : ''})`).join(' · ')}</p>}
        {may && ['loaded', 'growing'].includes(b.status) && <button type="button" onClick={() => setFixing(true)} className="press min-h-11 rounded-xl px-3 text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-300 print:hidden">Correct layout</button>}
      </div>
    </Section>);
}

/** one piece: what it is, what is on it now, and every report with when and by whom */
function Piece({ c, h, s, may, first, close, code }: { c: Cell; h: number | null | undefined; s?: PieceState; may: boolean; first: boolean; close: () => void; code: string }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate(); const [ask, setAsk] = useState<string | null>(null); const [note, setNote] = useState('');
  const clear = (k: string) => gate(`${defectLabel(k)} not there · piece ${c.cell_no}, ${code}`, async () => {
    await act('defect.clear', { clear_id: uuid(), cell_id: c.id, defects: [k], note: note.trim() || null }, person!.id); setAsk(null); setNote(''); });
  return (
    <div className="rounded-xl bg-slate-500/5 p-3 text-sm" role="region" aria-label={`Piece ${c.cell_no}`}>
      <div className="flex items-start gap-2"><p className="min-w-0 flex-1 text-base font-semibold">{c.cell_no} · <PeCode no={c.piece_no} /></p>
        <button type="button" onClick={close} className="press -mr-1 -mt-1 min-h-11 px-3 font-semibold text-slate-700">Close</button></div>
      <p className="tabular-nums text-slate-800">{mm(c.start_length)} × {mm(c.start_width)} × {mm(h)} mm · {mm(c.start_weight)} ct<span className="block text-xs text-slate-600">{first ? 'L × W × H and weight at the start' : 'H at the start of this cycle · L × W and weight when it went on the holder'}</span></p>
      {!!s?.now.length && <ul className="mt-2 space-y-2">{s.now.map((k) => <li key={k} className={`rounded-lg px-3 py-1.5 ${isSerious(k) ? 'bg-red-500/10 text-red-800' : 'bg-amber-400/15 text-amber-900'}`}>
        <div className="flex min-h-9 items-center gap-2"><b className="min-w-0 flex-1">{defectLabel(k)}</b>
          {may && c.id && ask !== k && <button type="button" onClick={() => { setAsk(k); setNote(''); }} className="press min-h-11 px-2 font-semibold underline">Not there</button>}</div>
        {ask === k && <div className="space-y-2 pb-1.5"><input className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-slate-900" placeholder="Why? (optional)" aria-label="Why is it not there" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex gap-2"><button type="button" onClick={() => setAsk(null)} className="press min-h-11 flex-1 rounded-xl font-semibold ring-1 ring-inset ring-slate-300">Cancel</button>
            <button type="button" onClick={() => clear(k)} className="press min-h-11 flex-1 rounded-xl bg-slate-900 font-semibold text-white">Take off the map · PIN</button></div></div>}</li>)}</ul>}
      <h4 className="mt-3 text-xs font-semibold text-slate-600">Defect history, this cycle</h4>
      {s?.seen.length ? <ul className="mt-1 divide-y divide-slate-500/15">{s.seen.map((x, i) => <li key={i} className="py-1.5"><b>{defectLabel(x.key)}</b> · {fmt(x.at)}{x.by ? ` · ${x.by}` : ''}
          {x.waiting && <span className="text-sky-800"> · on this phone, not sent yet</span>}{x.note && <span className="block text-slate-700">{x.note}</span>}
          {x.cleared && <span className="block text-slate-600">Marked “not there” {fmt(x.cleared.at)}{x.cleared.by ? ` · ${x.cleared.by}` : ''}{x.cleared.note ? ` · ${x.cleared.note}` : ''}</span>}</li>)}</ul>
        : <p className="mt-1 text-slate-600">Nothing reported on this piece.</p>}
      {pinEl}
    </div>);
}

/** the Ø to start from when the batch has none: its own top moly, else the top moly of the last signed chamber load */
function guessHolder(m: Machine, b: Batch, molies: Floor['molies']): number | null {
  if (Number(b.molies?.[0]?.diameter) > 0) return Number(b.molies![0].diameter);
  const last = [...(m.prep?.stages ?? [])].filter((x) => x.stage === 'chamber_load' && (!x.batch_id || x.batch_id === b.id)).sort((x, y) => y.at.localeCompare(x.at))[0]?.data?.moly_ids;
  const top = Array.isArray(last) ? last[last.length - 1] : null; return molies.find((x) => x.id === top)?.diameter ?? null;
}
/** holder Ø for a batch that has none: tap the Ø of the top moly, or type it */
function HolderSize({ value, onChange, over, molies }: { value: string; onChange: (v: string) => void; /** mm of a piece */ over: number; molies: Floor['molies'] }) {
  const all = [...new Set(molies.map((x) => Math.round(Number(x.diameter))).filter((d) => holderMm(d, over)))].sort((a, b) => a - b);
  return (<div className="space-y-2 rounded-xl bg-amber-400/15 p-3" role="group" aria-label="Holder Ø">
    <label className="block text-sm font-semibold text-amber-900">Holder Ø in mm · this batch has none saved
      <input inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Holder Ø in mm" placeholder="Ø of the top moly" className="mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base tabular-nums text-slate-900" /></label>
    {all.length > 0 && <div className="flex flex-wrap gap-2">{all.map((d) => <button key={d} type="button" aria-pressed={Number(value) === d} onClick={() => onChange(String(d))}
      className={`press min-h-11 min-w-14 rounded-xl px-3 text-sm font-semibold tabular-nums ring-1 ring-inset ${Number(value) === d ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-900 ring-slate-300'}`}>{d}</button>)}</div>}
  </div>);
}

type P = Cell & Slot;
/** the real rows from the plotting photo; every piece keeps its heights and defects, the numbers follow the places again */
function CorrectLayout({ m, b, states, done }: { m: Machine; b: Batch; states: Map<string, PieceState>; done: () => void }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate(); const plots = usePlotUrls([m.cycle?.id]); const plot = m.cycle ? plots[m.cycle.id] : undefined;
  const [ver] = useState(() => layoutVer(b));   // the numbers this form was opened with
  // a batch with no holder Ø, or one that cannot be (0 mm, 5 mm), gets it here: from its top moly, the chamber load, or picked (audit P0, PE04)
  const size0 = Number(b.layout?.size) || Number(b.seed_size) || 0; const saved = holderMm(b.holder_size, size0); const { floor } = useFloor();
  const [typed, setTyped] = useState(() => { const d = holderMm(guessHolder(m, b, floor?.molies ?? []), size0); return d ? String(Math.round(d)) : ''; });
  const D = saved ?? holderMm(Math.round(Number(typed)), size0) ?? Math.ceil(placeCells(b.cells, b).D);
  const [from] = useState(() => { const { cells, size } = placeCells(b.cells, b); const rows = b.layout?.rows?.length ? b.layout.rows : rowsOf(cells);
    // an old batch has only row and order: its rows are drawn centred, then set right here
    const order = [...new Set(cells.map((c) => c.row))].sort((x, y) => x - y);
    const list: P[] = b.layout?.rows?.length ? cells : order.flatMap((r, i) => { const s = rowSlots(rows, size).filter((x) => x.row === i + 1); return cells.filter((c) => c.row === r).sort((x, y) => x.col - y.col).map((c, k) => ({ ...c, ...s[k] })); });
    const used = new Set(list.map((c) => slotKey(c, rows)));
    return { cells: list, layout: { rows, size, off: rowSlots(rows, size).map((s) => slotKey(s, rows)).filter((k) => !used.has(k)) } as Layout }; });
  const [cells, setCells] = useState<P[]>(from.cells); const [layout, setLayout] = useState<Layout>(from.layout); const [undo, setUndo] = useState<{ layout: Layout; cells: P[] } | null>(null); const [err, setErr] = useState<string | null>(null);
  const { slots, placed, overflow } = fillHolder(cells, layout); const wasNo = new Map(b.cells.map((c) => [c.id, c.cell_no])); const renum = placed.filter((c) => wasNo.get(c.id) !== c.cell_no);
  const save = () => {
    setErr(null); const mm = Math.round(Number(typed));
    if (!saved && !holderMm(mm, layout.size)) return setErr(`Enter the holder Ø: the top moly's Ø in mm, more than ${layout.size} and up to 200.`);
    if (overflow.length) return setErr(`${overflow.length} piece${overflow.length === 1 ? ' has' : 's have'} no place: add places to a row.`);
    const free = slots.filter((s) => !placed.some((c) => c.row === s.row && c.col === s.col));
    if (free.length) { setUndo({ layout, cells }); setLayout({ ...layout, off: [...(layout.off ?? []), ...free.map((s) => slotKey(s, layout.rows))] });
      return setErr(`${free.length} empty place${free.length === 1 ? '' : 's'} switched off, so the numbers now run 1–${placed.length}. Check them, then save again.`); }
    gate(`Correct layout · ${m.code}`, async () => {
      await act('layout.correct', { batch_id: b.id, layout_version: ver, ...(saved ? {} : { holder_size: mm }), layout, cells: placed.map((c) => ({ cell_id: c.id, row: c.row, col: c.col, x: c.x, y: c.y })) }, person!.id); done(); });
  };
  return (
    <Section title="Correct layout">
      <div className="surface space-y-3 rounded-2xl p-3" aria-label="Correct layout">
        <p className="text-sm text-slate-700">Set the pieces in each row as on the plotting photo, then move any piece that is on the wrong place. Heights and defects move with their piece.</p>
        <PlotPhoto src={plot} alt={`Plotting photo ${m.code}`} />
        {!saved && <HolderSize value={typed} onChange={(v) => { setErr(null); setTyped(v); }} over={size0} molies={floor?.molies ?? []} />}
        <HolderEditor<P> D={D} layout={layout} cells={cells} onChange={(c, l) => { setErr(null); setCells(c); if (l) setLayout(l); }} undo={undo} setUndo={setUndo} rowsOpen label="Layout to correct" look={(c) => look(c.id ? states.get(c.id) : undefined)} />
        {overflow.length > 0 && <p role="alert" className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-800">No place for <PeCodes nos={overflow.map((c) => c.piece_no)} />: add places to a row.</p>}
        <p className="text-sm text-slate-700" role="status">{renum.length ? <><b>{renum.length} number{renum.length === 1 ? '' : 's'} change:</b> {renum.slice(0, 8).map((c) => `${wasNo.get(c.id)} → ${c.cell_no}`).join(', ')}{renum.length > 8 ? ' …' : ''}</> : 'No piece number changes.'}</p>
        {err && <p role="alert" className="text-sm font-medium text-red-700">{err}</p>}
        <div className="flex gap-2"><button type="button" onClick={done} className="press min-h-12 flex-1 rounded-xl font-semibold ring-1 ring-inset ring-slate-300">Cancel</button>
          <button type="button" onClick={save} className="press min-h-12 flex-1 rounded-xl bg-slate-900 font-semibold text-white">Save layout · PIN</button></div>
      </div>
      {pinEl}
    </Section>);
}
