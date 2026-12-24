'use client';
import { PeCode } from '@/components/PeCode';
import { FinalDecide } from '@/components/FinalApproval';
import RunPicker from '@/components/RunPicker';
import { useMemo, useRef, useState } from 'react';
import PhotoInput from '@/components/PhotoInput';
import PhotoView from '@/components/PhotoView';
import SignOff from '@/components/SignOff';
import { LockedLine, TimeLock, useTimeLock } from './TimeLock';
import { LOCK_OLD } from '@/lib/timeLock';
import Link from 'next/link';
import { act, type Batch, batchTitle, batchWhere, depositionArea, firstRunNo, loadedWeight, type Machine, nextCycleNo, runTaken, suggestRunNo, useFloor, batchHint } from '@/lib/floor';
import { contFind, contMatches, contSort } from '@/lib/continuePick';
import Scanner from '@/components/Scanner';
import { labelBatch } from '@/lib/shortcode';
import MolyPicker from './MolyPicker';
import { type Moly, stackText, stackWarning } from '@/lib/moly';
import { BatchName } from '@/components/ui';
import { DepositionBar } from './LoadBatch';
import RowsPanel from './RowsPanel';
import Num from '@/components/Num';
import type { PhotoRef } from '@/lib/photos';
import { offerCrop } from '@/lib/cropJob';
import { useBatchMade } from '@/lib/batchMade';
import HolderGrid from '@/components/HolderGrid';
import { layoutVer, packRows, placeCells, rowsFree, rowsOf, rowsPayload, rowsProblem } from '@/lib/layout';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { staffOf } from '@/lib/staff';
import { fromLocalInput, toLocalInput } from './time';
import { PreGrowth } from './Sop';
import StartWeight from './StartWeight';
import { readWeight, weightPayload } from '@/lib/startWeight';
import { setBacklog } from '@/lib/sop';
import { pickerLine, prepOf, RAIL } from '@/lib/prepFlow';
import { type HoldTag, holdText } from '@/lib/hold';
import HoldPick from '@/components/HoldPick';

const input = 'mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3';

/** Which batch goes in (owner 03-12-2026): a machine runs one batch at a time, and any waiting batch can start on any cleaned machine.
 *  Picker (owner 21-12-2026): search / scan, "Ready for PExx" first, then other ready lots, newest first; lots at laser / polish
 *  folded away unless searched for. Never auto-picks a blocked lot while a ready one is there. */
export default function StartCycle({ m, done, pick }: { m: Machine; done: () => void; pick?: string | null }) {
  const { floor } = useFloor();
  const choices: Batch[] = m.state === 'loaded' && m.batch ? [m.batch]
    : [...(m.batch ? [m.batch] : []), ...(floor?.batches ?? []).filter((b) => b.id !== m.batch?.id && !b.final)];   // a Final batch never starts again
  const [chosen, setBid] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState(''); const [scan, setScan] = useState(false); const [scanMsg, setScanMsg] = useState<string | null>(null);
  const search = useRef<HTMLInputElement>(null); const hideKeys = () => { if (document.activeElement === search.current) search.current?.blur(); };   // a finger scrolling the list closes the keyboard (22-12-2026); not onScroll: that also fires when typing shortens the list
  const [showBlocked, setShowBlocked] = useState(false); const [askSwitch, setAskSwitch] = useState<string | null>(null);
  // the batch being prepped here (owner 21-12-2026): its signed prep steps keep it picked after the app is closed and opened again
  const prepRows = [...(m.prep?.stages ?? []), ...(m.prep?.leak_tests ?? [])].filter((x) => !!x.batch_id);
  const prepBatchId = [...prepRows].sort((a, b) => b.at.localeCompare(a.at))[0]?.batch_id ?? null;
  const prepCount = (id: string) => prepRows.filter((x) => x.batch_id === id).length;
  const ready = (b: Batch) => !batchWhere(b).blocked;
  const here = (b: Batch) => b.id === m.batch?.id || b.last_cycle?.machine === m.code;
  // explicit pick → this machine's batch → the batch being prepped here → ready & last run here → first ready → first
  const batch = choices.find((b) => b.id === chosen) ?? contFind(choices, pick) ?? choices.find((b) => b.id === m.batch?.id)
    ?? choices.find((b) => b.id === prepBatchId) ?? choices.find((b) => ready(b) && b.last_cycle?.machine === m.code) ?? choices.find(ready) ?? choices[0] ?? null;
  const bid = batch?.id ?? null;
  if (!choices.length) return (
    <div className="space-y-3 rounded-2xl bg-white p-5 shadow-sm">
      <h2 className="text-lg font-bold">No batch waiting</h2>
      <p className="text-sm text-slate-600">Make a batch in Batches first, then start it on {m.code}.</p>
      <Link href="/batches?make=1" className="flex h-12 items-center justify-center rounded-xl bg-slate-900 font-semibold text-white">Make a batch</Link>
    </div>);
  const choose = (id: string, sure = false) => {
    // switching away from the batch whose prep is signed here asks first: its signed steps stay with it, the new batch starts its prep again
    if (!sure && prepBatchId && bid === prepBatchId && id !== prepBatchId) { setAskSwitch(id); return; }
    setAskSwitch(null); setBid(id); setOpen(false); setQ(''); setScan(false); setScanMsg(null); };
  const prepBatch = prepBatchId ? choices.find((b) => b.id === prepBatchId) ?? null : null;
  const searching = q.trim() !== '';
  const hits = contSort(choices.filter((b) => contMatches(b, q)));
  const readyHere = hits.filter((b) => ready(b) && here(b)); const otherReady = hits.filter((b) => ready(b) && !here(b));
  const blocked = hits.filter((b) => !ready(b));
  // a batch card (owner 21-12-2026): line 1 the name (no "PExx ·" when it is this machine), its cycle pill and the prep it has here;
  // line 2 pieces · carats · when, and where it was only when that is news. The whole card is the button: no radio, no repeated words.
  const row = (b: Batch) => {
    const where = batchWhere(b); const on = bid === b.id;
    const rows = { st: (m.prep?.stages ?? []).filter((x) => x.batch_id === b.id), lt: (m.prep?.leak_tests ?? []).filter((x) => x.batch_id === b.id) };
    const prep = rows.st.length || rows.lt.length ? prepOf(rows.st, rows.lt) : null;
    return (
      <button key={b.id} type="button" aria-pressed={on} onClick={() => (on ? setOpen((x) => !x) : choose(b.id))}
        aria-label={`Batch ${b.batch_no ?? 'new'}${b.ident_run ? ` · ${batchTitle(b, '')}` : ''} · cycle ${nextCycleNo(b)}${prep ? ` · ${prep.label}` : ''}`}
        className={`press block min-h-14 w-full rounded-xl px-3 py-2 text-left ring-1 ring-inset ${on ? 'bg-sky-500/5 ring-2 ring-sky-600' : 'bg-white ring-slate-200'}`}>
        <span className="flex min-w-0 items-center gap-2">
          <span className="flex min-w-0 items-baseline gap-2"><PeCode no={b.batch_no ?? 'New batch (number on sync)'} hint={batchHint(b)} now /></span>
          <span className="shrink-0 rounded-md bg-slate-500/10 px-1.5 py-0.5 text-xs font-semibold text-slate-800">C{nextCycleNo(b)}</span>
          {where.blocked ? <span className="ml-auto shrink-0 rounded-full bg-amber-400/20 px-2 py-0.5 text-xs font-semibold text-amber-900">{where.text}</span>
            : prep && <span className="ml-auto shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-800">{prep.rail === 1 ? prep.label : RAIL[prep.rail - 1]}</span>}</span>
        <span className="mt-0.5 block truncate text-xs text-slate-600">{pickerLine(b, m.code)}</span>
      </button>);
  };
  const group = (title: string, list: Batch[]) => list.length > 0 && <div className="space-y-2"><p className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{title} · {list.length}</p>{list.map(row)}</div>;
  return (
    <div className="space-y-4">
      {choices.length > 1 && (
        <section className="rounded-2xl bg-white p-4 shadow-sm" aria-label="Pick batch">
          <div className="mb-2 flex items-center gap-2"><h2 className="flex-1 font-semibold">Which batch goes in {m.code}?</h2>
            {/* the list folds to the chosen batch so the start form is right below it, no scrolling past every batch (owner 12-12-2026) */}
            {!open ? <button type="button" onClick={() => setOpen(true)} className="press flex h-11 shrink-0 items-center rounded-full bg-sky-500/10 px-4 text-sm font-medium text-sky-800">Change · {choices.length}</button>
              : null}</div>
          {batch && row(batch)}
          {/* the list opens as a bottom sheet (owner 21-12-2026) so the checklist below stays where it is; search and scan on top */}
          {open && <div className="fixed inset-0 z-[60] flex items-end bg-black/60" onClick={() => { setOpen(false); setQ(''); setScan(false); setAskSwitch(null); }}>
           <div role="dialog" aria-modal="true" aria-label={`Which batch goes in ${m.code}?`} onClick={(e) => e.stopPropagation()}
            style={{ maxHeight: 'min(85dvh, calc(100dvh - var(--kb-inset, 0px) - 1rem))', marginBottom: 'var(--kb-inset, 0px)' }}
            className="flex max-h-[85dvh] w-full flex-col gap-3 rounded-t-3xl bg-white p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] shadow-xl">
            <div className="flex items-center gap-2"><h2 className="flex-1 font-semibold">Batch for {m.code} · {choices.length}</h2>
              <button type="button" onClick={() => { setOpen(false); setQ(''); setScan(false); setAskSwitch(null); }} className="press flex h-11 shrink-0 items-center rounded-full px-4 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300">Close</button></div>
            <div className="flex gap-2">
              <input ref={search} className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3" type="search" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search batch"
                placeholder="Search PE23, P1084, CH/PK…" />
              <button type="button" aria-pressed={scan} onClick={() => { setScan(!scan); setScanMsg(null); }}
                className={`h-12 shrink-0 rounded-xl px-3 text-sm font-semibold ring-1 ${scan ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-300'}`}>Scan QR</button></div>
            {scan && <Scanner onNoCamera={() => { setScan(false); setScanMsg('No camera: type the code instead.'); }}
              onCode={(c, raw) => { const named = labelBatch(raw); const h = contFind(choices, named ? raw : c);
                if (h) choose(h.id); else { setQ(named ? '' : c); setScan(false); setScanMsg(named ? `${named} is not waiting to start (running, Final or finished). Pick another batch below.` : `${c}: no single batch found, pick it below.`); } return { ok: !!h }; }} />}
            {scanMsg && <p role="status" className="text-sm text-amber-800">{scanMsg}</p>}
            {prepBatch && bid === prepBatch.id && <p className="rounded-xl bg-amber-400/15 px-3 py-2 text-sm text-amber-900" role="note">
              Prep is signed on {m.code} for {batchTitle(prepBatch)} ({prepCount(prepBatch.id)} step{prepCount(prepBatch.id) > 1 ? 's' : ''}). Pick another batch only if that batch is not going in.</p>}
            {askSwitch && prepBatch && <div className="space-y-2 rounded-xl bg-amber-400/15 p-3 text-sm text-amber-900" role="alertdialog" aria-label="Switch batch">
              <p className="font-semibold">Switch from {batchTitle(prepBatch)}?</p>
              <p>Its {prepCount(prepBatch.id)} signed prep step{prepCount(prepBatch.id) > 1 ? 's stay' : ' stays'} with it; {batchTitle(choices.find((b) => b.id === askSwitch))} starts its prep again from Chamber load.</p>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setAskSwitch(null)} className="press h-12 rounded-xl bg-white font-semibold text-slate-900 ring-1 ring-inset ring-slate-300">Keep {batchTitle(prepBatch)}</button>
                <button type="button" onClick={() => choose(askSwitch, true)} className="press h-12 rounded-xl bg-amber-700 font-semibold text-white">Switch anyway</button></div></div>}
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1" onTouchMove={hideKeys}>
              {group(`Ready for ${m.code}`, readyHere)}
              {group('Other ready', otherReady)}
              {/* blocked lots (at laser / polish, or Final waiting for the Admin) stay folded unless searched or scanned for */}
              {blocked.length > 0 && (searching || showBlocked ? group('Cannot start yet', blocked)
                : <button type="button" onClick={() => setShowBlocked(true)} className="min-h-10 px-1 text-sm font-medium text-amber-800 underline">Show {blocked.length} that cannot start yet</button>)}
              {!hits.length && <p className="px-1 text-sm text-slate-600">No batch matches “{q}”.</p>}
            </div></div></div>}
        </section>)}
      {batch && batchWhere(batch).blocked
        ? <div className="rounded-2xl bg-amber-50 p-5 text-amber-900" role="alert"><p className="font-semibold">{batchTitle(batch)} cannot start yet</p><p className="mt-1 text-sm">{batchWhere(batch).blocked}</p>
            {batch.last_cycle?.final_pending && batch.last_cycle.cycle_id && <FinalDecide cycleId={batch.last_cycle.cycle_id} avg={batch.last_cycle.avg_final} cycleNo={batch.last_cycle.cycle_no} />}
            <Link href={`/batch?id=${batch.id}`} className="mt-3 flex h-12 items-center justify-center rounded-xl bg-white font-semibold text-amber-900 ring-1 ring-amber-300">Open batch</Link></div>
        : batch && <PreGrowth key={batch.id} m={m} batch={batch}>{(locked) => <StartForm m={m} batch={batch} done={done} locked={locked} />}</PreGrowth>}
    </div>);
}

/** Start methane (owner 19-12-2026): `locked` = the start time is the tap and cannot be typed (admin backlog mode unlocks it) */
function StartForm({ m: machine, batch, done, locked = false }: { m: Machine; batch: Batch; done: () => void; locked?: boolean }) {
  const m = { ...machine, batch };   // the form works on the picked batch
  const { person, boot } = useSession(); const { floor } = useFloor();
  const cycleNo = nextCycleNo(batch);
  const fromPieces = cycleNo > 1 && batch.last_cycle?.output === 'pieces';   // last cycle came out as separate pieces: they go back in as they are
  const isChoc = cycleNo > 1 && !fromPieces; const regrow = cycleNo > 1;
  // the batch's run name never changes between cycles, only the cycle no. does (owner 21-12-2026; batch = machine + run name, 10-12-2026)
  const fixedRun = (cycleNo > 1 ? batch.last_cycle?.run_no : null) || firstRunNo(batch, m.code);
  const [runNo, setRunNo] = useState(fixedRun ?? suggestRunNo(m.code, m.runs_this_month));
  const runHead = runNo.includes('/') ? runNo.slice(0, runNo.lastIndexOf('/') + 1) : `${m.code}/`; const runTail = runNo.slice(runHead.length);
  const [start, setStart] = useState(toLocalInput(new Date()));
  const [late, setLate] = useState('Entered late'); const [remark, setRemark] = useState('');
  const [photos, setPhotos] = useState<PhotoRef[]>([]);
  // cycle 1 uses the plotting photo taken when the batch was made (owner 07-12-2026); later cycles take a new one
  const { made } = useBatchMade(cycleNo === 1 ? batch.id : null); const batchPhoto = cycleNo === 1 && !!made?.photo;
  const cont = cycleNo > 1 ? batch.continued ?? null : null;   // same-batch continuation (0131): its plotting photo, weight and heights are already in
  // after polish / laser separation if done; a faced chocolate (same height facing) starts every piece at the faced height (owner 07-12-2026),
  // also when the facing was received offline on this phone and the server copy does not have it yet
  const faced = isChoc && m.batch?.last_cycle?.chocolate?.faced ? Number(m.batch.last_cycle.chocolate.height) || null : null;
  const prev: Record<string, number | null> = faced ? Object.fromEntries((m.batch?.cells ?? []).map((c) => [String(c.cell_no), faced]))
    : m.batch?.now_heights ?? m.batch?.last_cycle?.final_heights ?? {};
  const [cid] = useState(() => uuid());   // one id for this start: tapping again after a dropped connection is the same cycle
  const [heights] = useState<Record<string, string>>(() => Object.fromEntries((m.batch?.cells ?? []).map((c) =>
    [String(c.cell_no), String(regrow ? (prev[String(c.cell_no)] ?? c.start_height ?? '') : (c.start_height ?? ''))])));
  const [showH, setShowH] = useState(false); const [micro, setMicro] = useState('');
  // Hold before a re-growth (owner 02-12-2026): defect / not suited, out of this run. Only separate pieces (0162); pieces are added only in Make a batch
  const [hold, setHold] = useState<Record<number, string>>({}); const [rows, setRows] = useState<number[] | null>(null);   // rows: new rows after a re-pack
  const [seedIn, setSeedIn] = useState('');   // only an old batch without a seed size
  const [startW, setStartW] = useState('');   // Total Starting Weight as weighed now (0160)
  const [ver] = useState(() => layoutVer(batch));   // the piece numbers this form was opened with (0153)
  // Moly details (owner 21-12-2026): optional at Make a batch, confirmed and editable here, needed to start
  const own = useMemo(() => (batch.molies ?? []).filter((x): x is typeof x & { id: string } => !!x.id), [batch.molies]);   // top first
  // picked at Chamber load (owner 21-12-2026): when the batch has no molies / stacking yet, the latest signed chamber load fills them in
  const chamber = (machine.prep?.stages ?? []).filter((x) => x.stage === 'chamber_load' && (!x.batch_id || x.batch_id === batch.id)).sort((a, b) => a.at.localeCompare(b.at)).pop()?.data;
  const chamberStack = typeof chamber?.moly_stacking === 'string' ? chamber.moly_stacking.trim() : '';
  const chamberTop = own.length || !Array.isArray(chamber?.moly_ids) ? [] : (chamber.moly_ids as unknown[]).filter((x): x is string => typeof x === 'string').reverse();   // top first
  const first = own.length ? own.map((x) => x.id) : chamberTop;
  const [slots, setSlots] = useState<{ top: string | null; mid: string | null; bottom: string | null }>(() => ({
    top: first[0] ?? null, mid: first.length > 2 ? first[1] : null, bottom: first.length > 1 ? first[first.length - 1] : null }));
  const [molyTouched, setMolyTouched] = useState(chamberTop.length > 0); const [midOn, setMidOn] = useState(first.length > 2);
  const [openSlot, setOpenSlot] = useState<'top' | 'mid' | 'bottom' | null>(first.length ? null : 'top');
  const [stackEdited, setStackEdited] = useState<string | null>(() => batch.moly_stacking_text?.trim() || chamberStack || null);
  const molyPool: Moly[] = useMemo(() => [...own.map((x) => ({ id: x.id, moly_no: x.moly_no, kind: x.kind, diameter: x.diameter, thickness: x.thickness, button: x.button, code: x.code })),
    ...(floor?.molies ?? []).filter((x) => !own.some((o) => o.id === x.id))], [own, floor?.molies]);
  const molyOf = (id: string | null) => (id ? molyPool.find((x) => x.id === id) ?? null : null);
  const top = molyOf(slots.top), mid = midOn ? molyOf(slots.mid) : null, bottom = molyOf(slots.bottom);
  const topFirst = [top, mid, bottom].filter(Boolean) as Moly[];
  const molyIds = [...topFirst].reverse().map((x) => x.id);   // saved bottom → top (the last one is the top moly)
  const freeFor = (mine: string | null) => molyPool.filter((x) => x.id === mine || !molyIds.includes(x.id));
  const stack = stackEdited ?? stackText(topFirst);
  const setSlot = (k: 'top' | 'mid' | 'bottom', x: Moly | null) => { setSlots((v) => ({ ...v, [k]: x?.id ?? null })); setStackEdited(null); setMolyTouched(true);
    if (x) setOpenSlot(k === 'top' && !slots.bottom ? 'bottom' : null); };
  const swapWarn = stackWarning(top, bottom);
  const topD = Number(top?.diameter) > 0 ? Math.floor(Number(top!.diameter)) : null;   // holder Ø = the top moly's Ø (owner 16-12-2026)
  const [askHold, setAskHold] = useState<number | null>(null); const [holdAs, setHoldAs] = useState<HoldTag | null>(null); const [signing, setSigning] = useState(false); const [err, setErr] = useState<string | null>(null);
  const lock = useTimeLock();   // owner 24-12-2026: the ticked minute is the start, not the minute of the PIN
  if (!person) return null;
  const startDate = locked ? new Date(lock.at ?? Date.now()) : fromLocalInput(start);
  const lateMin = (Date.now() - startDate.getTime()) / 60_000;
  const needsLate = lateMin > 15;
  // Main sheet: Initial Hg / SW (first cycle) or Re-growth Hg / R.SW — worked out, not typed
  const active = m.batch.cells.filter((c) => !hold[c.cell_no]);
  const hs = active.map((c) => heights[String(c.cell_no)]).map(Number).filter((x) => x > 0);
  const avgH = hs.length ? hs.reduce((a, b) => a + b, 0) / hs.length : null;
  // deposition area of this run (owner 04-12-2026): held pieces leave; batch pieces count as square (no length stored);
  // a piece without a width counts as the seed size² (cutover / old batches showed a false 0.0 %), on the top moly's Ø when picked
  const seed = Number(m.batch.seed_size); const depD = topD ?? Number(m.batch.holder_size);
  const dep = depositionArea(active.map((c) => ({ width: c.start_width })), depD, seed > 0 ? seed : undefined);
  // one live batch per machine + run name (0146): cycle 1 cannot take another batch's name; cycle 2+ keeps its own and is never checked
  const dupRun = cycleNo === 1 ? runTaken(floor, m.code, runNo, batch.id) : null;
  const sw = cont ? Number(cont.weight) || null : fromPieces ? Number(m.batch.weight_now ?? m.batch.last_cycle?.output_weight ?? 0) || null : isChoc ? Number(m.batch.last_cycle?.chocolate?.weight ?? 0) || null : loadedWeight(m.batch);
  const typedSw = readWeight(startW); const swIn = typedSw ?? sw;

  const size = Number(batch.layout?.size) || seed || Number(seedIn) || 0, rowD = Math.floor(depD) || 0, held = Object.keys(hold).length;
  const mayRows = fromPieces && active.length > 0 && active.every((c) => c.id) && rowsFree(batch.layout, active.length);
  const packed = mayRows && rows && !rowsProblem(rows, active.length, size, rowD) ? packRows(active, rows, size) : null;
  const go = () => {
    setErr(null);
    if (startDate.getTime() > Date.now() + 5 * 60_000) return setErr('Start time is in the future.');
    const lastEnd = batch.last_cycle?.end_at ? Date.parse(batch.last_cycle.end_at) : NaN;   // same rule as the server (0075)
    if (startDate.getTime() < lastEnd) return setErr(`Start time is before cycle ${batch.last_cycle?.cycle_no} of ${batchTitle(batch, 'this batch')} ended (${new Date(lastEnd).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}). Check the date, or the batch picked.`);
    if (!photos.length && !batchPhoto && !cont) return setErr('Take the plotting/layout photo first.');
    if (!active.length) return setErr('Every piece is held: nothing goes in.');
    if (mayRows && rows && !packed) return setErr(`Rows: ${rowsProblem(rows, active.length, size, rowD)}`);
    if (dupRun) return setErr(`${batchTitle(dupRun)} is already batch ${dupRun.batch_no ?? ''}: open it to continue, or pick the next run no.`);
    // a real moly, always (owner 24-12-2026): typed stacking is only a note
    if (!top) { setOpenSlot('top'); return setErr('Pick the top moly first. Typed stacking alone does not start a cycle.'); }
    if (locked && !lock.take()) return setErr(lock.at ? LOCK_OLD : 'Tick the time box first: methane is ON, lock the start.');
    setSigning(true);
  };
  return (
    <div className="space-y-4" data-kb-context={`${m.code} · Start ${batchTitle(batch)}`}>
      <h2 className="text-lg font-bold">Start cycle {cycleNo} · {fromPieces ? 'separate pieces' : isChoc ? <PeCode no={m.batch.last_cycle?.chocolate?.chocolate_no ?? 'chocolate'} hint={{ machine: m.batch.ident_machine, run: m.batch.ident_run, cycle: m.batch.last_cycle?.cycle_no }} /> : 'batch'}</h2>
      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        {/* run name at the top, highlighted and filled in (owner 10-12-2026: "the batch always has the run name ... with the machine number");
            it was hidden under More details */}
        {/* picked, never typed (owner 12-12-2026: no spelling mistakes); cycle 1 keeps the batch's own name, set when the batch was made */}
        <div className="block rounded-xl bg-indigo-500/10 p-3 text-sm font-medium text-slate-800"><span className="flex min-w-0 items-center justify-between gap-2">Run name{runNo.trim() ? <BatchName machine={m.code} run={runNo.trim()} /> : null}</span>
          {fixedRun ? <span className="mt-1 block text-xs font-normal text-slate-600">{cycleNo > 1 ? 'The batch\'s run name stays the same every cycle.' : <>The batch&apos;s own name, set when it was made.</>}</span>
            : <><div className="mt-2"><RunPicker value={runTail} onChange={(v) => setRunNo(runHead + v)} fallback={suggestRunNo(m.code, m.runs_this_month).replace(/^.*\//, '')} /></div>
              <span className="mt-1 block text-xs font-normal text-slate-600">Run no. = this machine&apos;s highest run no. this month + 1. Change it only if it is wrong.</span></>}
          {dupRun && <p className="mt-2 rounded-lg bg-red-500/10 px-3 py-2 text-sm font-normal text-red-800" role="alert">{batchTitle(dupRun)} is already batch {dupRun.batch_no ? <PeCode no={dupRun.batch_no} hint={batchHint(dupRun)} /> : <b>saved</b>}.{' '}
            <Link href={`/batch?id=${dupRun.id}`} className="font-semibold underline">Open / continue it</Link> or pick the next run no.</p>}</div>
        <div className="space-y-2 rounded-xl bg-slate-50 p-3" aria-label="Moly details">
          <p className="flex items-baseline justify-between gap-2 text-sm font-medium">Moly details<span className="text-red-600"> *</span>
            <span className="ml-auto text-xs font-normal text-slate-600">{topD ? `Holder Ø ${topD} mm` : `Holder Ø ${Number(m.batch.holder_size)} mm`}</span></p>
          <MolyPicker label="Top moly" hint="flat, bigger · pieces sit on it" prefer="flat" molies={freeFor(slots.top)} value={top} onChange={(x) => setSlot('top', x)} open={openSlot === 'top'} setOpen={(v) => setOpenSlot(v ? 'top' : null)} />
          {midOn ? <MolyPicker label="Middle moly" hint="only for 3 molies" prefer="all" molies={freeFor(slots.mid)} value={mid} onChange={(x) => { setSlot('mid', x); if (!x) setMidOn(false); }} open={openSlot === 'mid'} setOpen={(v) => setOpenSlot(v ? 'mid' : null)} />
            : <button type="button" onClick={() => { setMidOn(true); setOpenSlot('mid'); }} className="min-h-9 px-1 text-sm font-medium text-slate-600 underline">+ a middle moly</button>}
          <MolyPicker label="Bottom moly" hint="smaller, usually groove" prefer="groove" molies={freeFor(slots.bottom)} value={bottom} onChange={(x) => setSlot('bottom', x)} open={openSlot === 'bottom'} setOpen={(v) => setOpenSlot(v ? 'bottom' : null)} />
          {swapWarn && <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900" role="status">{swapWarn}</p>}
          <label className="block text-sm font-medium">Moly stacking (auto, editable)
            <input className={input} value={stack} onChange={(e) => setStackEdited(e.target.value)} aria-label="Moly stacking" placeholder="e.g. 80*4(F) + 60*4(G)" /></label>
        </div>
        {!locked && <label className="block text-sm font-medium">Start time<input type="datetime-local" className={input} value={start} onChange={(e) => setStart(e.target.value)} /></label>}
        {needsLate && !locked && <label className="block text-sm font-medium text-amber-800">Entered {Math.round(lateMin)} min after start: reason
          <input className={input} value={late} onChange={(e) => setLate(e.target.value)} /></label>}
        <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700" aria-label="Pieces summary">
          <b>{active.length} pcs</b> · avg height <b>{avgH != null ? `${avgH.toFixed(2)} mm` : '—'}</b> · <b>{swIn != null ? `${swIn.toFixed(2)} ct` : '—'}</b></p>
        <StartWeight value={startW} onChange={setStartW} calc={sw} from={cont ? 'weighed at the continuation' : cycleNo === 1 ? 'when the batch was made' : isChoc ? 'the chocolate now' : 'the pieces after the last cycle'}
          note={held ? 'Pieces are held here: the calculated weight still counts them. Weigh what goes in.' : 'Weigh what goes in. Left empty, the calculated weight is used.'} />
        {batchPhoto && !photos.length && <div className="flex items-center gap-3 rounded-xl bg-emerald-50 p-2 text-sm text-emerald-900" aria-label="Batch plotting photo">
          {made?.url && <PhotoView src={made.url} alt="Plotting photo of the batch" className="h-16 w-16" />}
          <span>Plotting photo taken when the batch was made{made?.made_by ? ` by ${made.made_by}` : ''}. Add a new one only if the layout changed.</span></div>}
        {cont && !photos.length && <p className="rounded-xl bg-emerald-50 p-2 text-sm text-emerald-900" aria-label="Continuation plotting photo">
          Same-batch continuation saved: plotting photo, {Number(cont.weight).toFixed(2)} ct and heights are in{cont.held ? ` (${cont.held} held)` : ''}.</p>}
        <PhotoInput label={batchPhoto || cont ? 'New plotting photo (optional)' : 'Plotting / layout photo'} kind="plotting" value={photos} onChange={setPhotos} required={!batchPhoto && !cont} />
        {(batchPhoto || cont) && !photos.length && held > 0 && <p className="rounded-xl bg-amber-50 p-2 text-sm text-amber-900">Pieces were held after this photo. Take a new one to crop each block again.</p>}
        <details>
          <summary className="min-h-10 cursor-pointer text-sm font-medium text-slate-600">More details (microscope, remark)</summary>
          <div className="mt-2 space-y-3">
            <label className="block text-sm font-medium">Microscope checked by
              <select className={input} value={micro} onChange={(e) => setMicro(e.target.value)} aria-label="Microscope checked by">
                <option value="">—</option>{staffOf(boot).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label className="block text-sm font-medium">Remark<input className={input} value={remark} onChange={(e) => setRemark(e.target.value)} /></label>
          </div>
        </details>
      </section>
      {regrow && (() => {
        const g = placeCells(m.batch.cells, m.batch);
        const tap = (s: { row: number; col: number }) => { const c = g.cells.find((x) => x.row === s.row && x.col === s.col); if (!c) return;
          if (hold[c.cell_no]) setHold((h) => { const n = { ...h }; delete n[c.cell_no]; return n; }); else { setHoldAs(null); setAskHold(c.cell_no); } };
        return (
          <section className="rounded-2xl bg-white p-4 shadow-sm">
            <div className="mb-1 flex items-baseline justify-between"><h3 className="font-semibold">Pieces this run</h3>
              <span className="text-sm text-slate-600">{fromPieces && `Hold ${held} · `}Run pcs <b>{active.length}</b></span></div>
            {fromPieces ? <p className="mb-2 text-xs text-slate-600">Tap a piece to hold it (defect / not suited).</p>
              : <p role="note" className="mb-2 rounded-xl bg-slate-500/10 px-3 py-2 text-sm text-slate-700">The pieces are joined in one chocolate, so none can be held. To hold a piece, separate the chocolate at the laser first.</p>}
            <p className="mb-2 text-xs text-slate-600">New pieces are added only in <Link href="/batches?make=1" className="font-semibold text-sky-700 underline">Make a batch</Link>.</p>
            <HolderGrid D={g.D} known={g.known} size={g.size} label="Pieces this run" className="mx-auto w-full max-w-[420px]" onTap={fromPieces ? tap : undefined} cells={g.cells.map((c) => ({ row: c.row, col: c.col, x: c.x, y: c.y,
              no: c.cell_no, main: hold[c.cell_no] ? 'hold' : Number(heights[String(c.cell_no)]) > 0 ? Number(heights[String(c.cell_no)]).toFixed(2) : null,
              look: hold[c.cell_no] ? 'held' : c.piece_type, aria: `${hold[c.cell_no] ? 'Held cell' : 'Cell'} ${c.cell_no}` }))} />
            {held > 0 && <ul className="mt-2 text-sm">{Object.entries(hold).map(([no, why]) => <li key={no} className="text-red-700">Hold cell {no} · {why}</li>)}</ul>}
            {held > 0 && <p className="mt-2 rounded-xl bg-sky-50 px-3 py-2 text-sm text-sky-900 ring-1 ring-inset ring-sky-200" role="note">
              The pieces change, so this batch gets a <b>new batch number</b> when the cycle starts. {m.batch.batch_no ? <PeCode no={m.batch.batch_no} hint={batchHint(m.batch)} /> : 'The old number'} stays in its history.</p>}
            <div className="mt-3"><DepositionBar dep={dep} diameter={depD} approx source={topD ? 'top moly' : 'holder'} seed={seed} /></div>
          </section>);
      })()}
      {mayRows && !(seed > 0) && <Num label="Seed size" unit="mm" value={seedIn} onChange={setSeedIn} />}
      {mayRows && <RowsPanel cells={active.map((c) => ({ id: c.id, cell_no: c.cell_no, piece_type: c.piece_type, height: heights[String(c.cell_no)] }))} size={size} D={rowD} photos={photos} plot={made?.url} rows={rows} start={rowsOf(active)} onRows={setRows}
        why={held ? 'Pieces are held. If the others were packed again, set their rows; left empty, every piece stays on its place.' : 'Set the rows if the pieces were packed again. Left empty, every piece stays on its place.'} />}
      {askHold !== null && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/35 animate-[fadein_.2s_ease-out] sm:items-center" onClick={() => setAskHold(null)}>
          <div className="w-full max-w-sm glass-sheet sheet-up rounded-t-3xl p-5 pb-8 sm:rounded-3xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Hold piece">
            <h3 className="mb-3 text-lg font-bold">Hold cell {askHold}: OK or REJECT?</h3>
            {/* a held piece is either OK or REJECT (owner 24-12-2026) */}
            <HoldPick value={holdAs} onChange={setHoldAs} />
            <p className="mb-2 mt-4 text-sm font-medium">Why</p>
            <div className="grid grid-cols-2 gap-2">{['Defect', 'Not suited'].map((why) => (
              <button key={why} disabled={!holdAs} onClick={() => { if (!holdAs) return; setHold((h) => ({ ...h, [askHold]: holdText(holdAs, why) })); setAskHold(null); }} className="h-14 rounded-xl bg-slate-900 font-semibold text-white disabled:opacity-40">{why}</button>))}</div>
            <button onClick={() => setAskHold(null)} className="mt-2 h-12 w-full rounded-xl border border-slate-300">Cancel</button>
          </div>
        </div>)}
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <button onClick={() => setShowH((s) => !s)} className="flex min-h-12 w-full items-center justify-between text-left text-sm font-medium">
          <span>Start heights per cell ({active.length}) {regrow ? (batch.route?.steps.some((x) => x.dept === 'polish' && x.back_at) ? '· after polish' : '· from last cycle') : '· from loading'}</span><span>{showH ? '▲' : '▼'}</span></button>
        {showH && <div className="mt-2 grid grid-cols-3 gap-2">
          {/* read-only (owner 16-12-2026): stock, last final height, laser facing or polish height; the server works them out the same way */}
          {active.map((c) => [String(c.cell_no), `Cell ${c.cell_no}`]).map(([k, l]) => (
            <div key={k} className="rounded-xl bg-slate-100 px-2 py-1.5" aria-label={`${l} start height`}><span className="block text-xs text-slate-600">{l}</span>
              <b className="tabular-nums text-slate-900">{Number(heights[k]) > 0 ? Number(heights[k]).toFixed(2) : '–'}</b> <span className="text-xs text-slate-600">mm</span></div>))}
        </div>}
      </section>
      {locked && <TimeLock lock={lock} name="Start time" tick="Recipe / methane is ON now — lock start at this time" />}
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <button onClick={go} className="h-14 w-full rounded-2xl bg-green-700 text-lg font-semibold text-white">{locked ? 'Start methane recipe' : 'Start cycle'} · sign with PIN</button>
      {/* any operator with a PIN signs on a shared phone (owner 21-12-2026, as in Sop.tsx); the read-only owner is never listed */}
      {signing && <SignOff title={`Start ${m.code} C${cycleNo}`} allowOther onCancel={() => setSigning(false)}
        detail={<LockedLine name={locked ? 'Locked start time' : 'Start time (typed)'} at={startDate.getTime()} />} onSigned={async (who) => {
        const at0 = locked ? lock.take() : startDate.getTime(); if (!at0) throw new Error(LOCK_OLD);
        await act('cycle.start', { cycle_id: cid, signed_by: who.id, ...weightPayload('start_weight', startW),
          // Moly details confirmed here (0146): saved on the batch, holder Ø from the top moly
          ...(molyTouched || own.length === (batch.molies ?? []).length ? { moly_ids: molyIds } : {}), moly_stacking_text: stack.trim() || null, ...(topD ? { holder_size: topD } : {}), machine_id: m.id, batch_id: m.batch!.id, start_at: new Date(at0).toISOString(), run_no: runNo.trim() || null,
          late_start_reason: needsLate && !locked ? (late.trim() || 'Entered late') : null, remark: remark.trim() || null, photos, microscope_by: micro || null,
          hold: Object.entries(hold).map(([no, reason]) => ({ cell_no: Number(no), reason })),
          layout_version: ver, ...(packed ? rowsPayload(packed, rows!, size) : {}) }, who.id, new Date(),
          // the start label for the paper Main Sheet (owner 21-12-2026)
          { ask: 'Cycle started', next: [{ label: 'Print start label', href: `/labels/start?code=${encodeURIComponent(m.code)}` }] });
        // a new plotting photo (always when pieces were held after a cycle): block photos (owner 24-12-2026)
        { const hint = batchHint(batch, machine); offerCrop({ batchId: batch.id, batchNo: batch.batch_no, hint, machine: hint.machine ?? null, run: hint.run ?? null, photos, cycle: cycleNo, after: true }); }
        setBacklog(m.id, false); done();
      }} />}
    </div>
  );
}
