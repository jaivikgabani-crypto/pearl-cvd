'use client';
import { peShown } from '@/lib/peNames';
import { PeCode, PeCodes } from '@/components/PeCode';
import { batchText } from '@/lib/batchName';
import { useDraftState } from '@/lib/drafts';
import DraftBar from '@/components/DraftBar';
import { PhotoPeek } from '@/components/Thumb';
import RunPicker from '@/components/RunPicker';
import Link from 'next/link';
import { usePinGate } from '@/components/SignOff';
import { BatchName, nameMatch } from '@/components/ui';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import Scanner from '@/components/Scanner';
import { numMatch } from '@/lib/numMatch';
import { useNumKeys } from '@/lib/numkeys';
import { exactQuery, lotCode, lotMatch, nextEmptyCell, pieceFilter, sizeFits, sizeQuery } from '@/lib/pieceSearch';
import Num from '@/components/Num';
import PhotoInput from '@/components/PhotoInput';
import { rememberBatchMade } from '@/lib/batchMade';
import type { PhotoRef } from '@/lib/photos';
import { offerCrop } from '@/lib/cropJob';
import { act, autoArrange, type Cell, depositionArea, fillHolder, type Floor, gridCells, type Machine, type PieceRow, type Pieces, runTaken, suggestRunNo, batchHint } from '@/lib/floor';
import { type Layout, numberCells, rowRoom, rowsOf, slotKey } from '@/lib/layout';
import { uuid } from '@/lib/outbox';
import { type Moly, stackText, stackWarning } from '@/lib/moly';
import MolyPicker from './MolyPicker';
import HolderEditor from './HolderEditor';
import StartWeight from './StartWeight';
import { readWeight, weightPayload } from '@/lib/startWeight';
import HolderGrid from '@/components/HolderGrid';
import { fromShortCode, normalizeScan, shortCode } from '@/lib/shortcode';
import { useSession } from '@/lib/session';
import { batchCode, originBreakdown } from '@/lib/peCode';
import { supabase } from '@/lib/supabase';

const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';
const LAST_MOLIES = 'pearl-last-molies';
/** a placed piece; x / y = where it sits on the moly (mm), so it keeps its spot when the seed size or moly changes */
type FullCell = Cell & { piece_id: string; start_length?: number | null; x: number; y: number };
type Kind = 'all' | 'seed' | 'block';

/** Make a batch. Without a machine (Batches area, owner 03-12-2026) it waits for a machine and gets the machine code at its first start. */
/** pick: a purchase's lot code (PS1002) from "Make a batch from these N pieces" (owner 20-12-2026): its available pieces come ticked, any size */
export default function LoadBatch({ m, floor, pieces, done, pick }: { m?: Machine; floor: Floor; pieces: Pieces | null; done: () => void; pick?: string }) {
  const DK = `batch:${m?.id ?? 'new'}`;   // form draft on this phone (owner 16-12-2026)
  const [bid] = useState(() => uuid());   // one id for this batch: Save tapped again after a dropped connection is the same batch, not a second one
  const { person } = useSession(); const { gate, pinEl } = usePinGate();
  const [recipe, setRecipe] = useDraftState(DK, 'recipe', floor.recipes.find((r) => r.name === 'Main Run')?.id ?? floor.recipes[0]?.id ?? '');
  const [seedSize, setSeedSize] = useDraftState(DK, 'seedSize', '10'); const [holderSize, setHolderSize] = useDraftState(DK, 'holderSize', '80');
  const [diag, setDiag] = useDraftState(DK, 'diag', '');
  // molies (owner 09-12-2026): top = flat, bigger (pieces sit on it); bottom = smaller, usually groove; a middle one only when needed
  const [topId, setTopId] = useDraftState<string | null>(DK, 'topId', null); const [bottomId, setBottomId] = useDraftState<string | null>(DK, 'bottomId', null);
  const [midId, setMidId] = useDraftState<string | null>(DK, 'midId', null); const [midOn, setMidOn] = useDraftState(DK, 'midOn', false);
  const [openSlot, setOpenSlot] = useState<'top' | 'mid' | 'bottom' | null>('top');
  const [stackEdited, setStackEdited] = useDraftState<string | null>(DK, 'stackEdited', null); const [notes, setNotes] = useDraftState(DK, 'notes', '');
  const [seedMake, setSeedMake] = useDraftState(DK, 'seedMake', ''); const [treat, setTreat] = useDraftState(DK, 'treat', '');
  const [cells, setCells] = useDraftState<FullCell[]>(DK, 'cells', []);
  // the rows set by hand, e.g. 4-6-6-6-6-4 (owner 23-12-2026); null = the best fit. off = places not used
  const [rowsSet, setRowsSet] = useDraftState<number[] | null>(DK, 'rows', null); const [off, setOff] = useDraftState<string[]>(DK, 'off', []);
  const [undo, setUndo] = useState<{ layout: Layout; cells: FullCell[] } | null>(null);
  const [picking, setPicking] = useState<{ row: number; col: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [photos, setPhotos] = useDraftState<PhotoRef[]>(DK, 'photos', []);
  const [hMin, setHMin] = useDraftState(DK, 'hMin', ''); const [hMax, setHMax] = useDraftState(DK, 'hMax', ''); const [kind, setKind] = useDraftState<Kind>(DK, 'kind', 'all');
  const [sizeF, setSizeF] = useDraftState<'seed' | 'any'>(DK, 'sizeF', 'seed'); const [q1, setQ1] = useDraftState(DK, 'q1', '');
  const [tick, setTick] = useState<Record<string, { type: 'seed' | 'block'; row: PieceRow }>>({});
  // the batch's name (owner 10-12-2026): machine + run name, e.g. PE01 MAY01-26, given when it is made
  const runFor = (id: string) => { const mm = floor.machines.find((x) => x.id === id); return mm ? suggestRunNo(mm.code, mm.runs_this_month).replace(/^[^/]*\//, '') : ''; };
  const [identMid, setIdentMid] = useDraftState(DK, 'identMid', m?.id ?? '');
  const [identRun, setIdentRun] = useDraftState(DK, 'identRun', m ? runFor(m.id) : '');
  const identCode = floor.machines.find((x) => x.id === identMid)?.code ?? '';
  // one live batch per machine + run name (0146): the same name again is a duplicate, the existing batch is continued instead
  const dupRun = identCode ? runTaken(floor, identCode, identRun, bid) : null;
  // trial run (owner 19-12-2026, PR #3): 'TR' in the name, searchable with "tr", left out of production stats
  const [trial, setTrial] = useDraftState(DK, 'trial', false);
  // next monthly run no. on that machine from the server's batch names (DEC01 → DEC02; 01 = run no. in the month, not the date); still editable
  const [runTouched, setRunTouched] = useState(false);
  useEffect(() => {
    if (!identMid || runTouched || !navigator.onLine) return; let live = true;
    void supabase().rpc('next_run_seq', { p_machine: identMid }).then(({ data }) => { if (live && typeof data === 'string' && data) setIdentRun(data); });
    return () => { live = false; };
  }, [identMid, runTouched]);   // eslint-disable-line react-hooks/exhaustive-deps

  const ss = Number(seedSize), hs = Number(holderSize);
  const molyOf = (id: string | null) => (id ? floor.molies.find((x) => x.id === id) ?? null : null);
  const top = molyOf(topId), mid = midOn ? molyOf(midId) : null, bottom = molyOf(bottomId);
  const topFirst = [top, mid, bottom].filter(Boolean) as Moly[];
  const molyIds = [...topFirst].reverse().map((x) => x.id);   // saved bottom → top (the last one is the top moly)
  const freeFor = (own: string | null) => floor.molies.filter((x) => x.id === own || !molyIds.includes(x.id));
  const stack = stackEdited ?? stackText(topFirst);
  // only one moly picked (no bottom): allowed, but said plainly (owner 11-12-2026: warn, don't block)
  const swapWarn = stackWarning(top, bottom);
  const warn = swapWarn ?? (top && !bottom && stackEdited == null ? 'Only a single moly is selected (no bottom moly).' : null);
  const last = useMemo(() => { try { const v = JSON.parse(localStorage.getItem(LAST_MOLIES) ?? 'null') as { top?: string; bottom?: string } | null;
    const t = v?.top ? floor.molies.find((x) => x.id === v.top) : null, b = v?.bottom ? floor.molies.find((x) => x.id === v.bottom) : null; return t || b ? { t: t ?? null, b: b ?? null } : null; } catch { return null; } }, [floor.molies]);
  // holder Ø = the top moly's Ø, where the pieces sit (owner 16-12-2026): picking the top moly sets it; it stays if the moly is removed
  const holdFrom = (id: string | null) => { const d = Number(molyOf(id)?.diameter); if (d > 0) setHolderSize(String(d)); };
  const setSlot = (k: 'top' | 'mid' | 'bottom', x: Moly | null) => { (k === 'top' ? setTopId : k === 'mid' ? setMidId : setBottomId)(x?.id ?? null); setStackEdited(null);
    if (k === 'top') holdFrom(x?.id ?? null);
    if (x) setOpenSlot(k === 'top' && !bottomId ? 'bottom' : null); };
  const topMoly = topFirst[0];   // the top moly touches the pieces (owner 04-12-2026)
  const molyD = Number(topMoly?.diameter ?? 0) || hs;
  // the grid is the real fit on the top moly (owner 16-12-2026): Ø of the top moly (else the holder size), whole mm as the server keeps it
  const D = Math.floor(molyD);
  const sizeOk = ss >= 1 && D <= 200 && ss < D;
  const grid = useMemo(() => gridCells(ss, D), [ss, D]);
  const best = useMemo(() => rowsOf(grid.cells), [grid]);
  const layout: Layout = useMemo(() => ({ rows: rowsSet ?? best, size: ss, off }), [rowsSet, best, ss, off]);
  // the number belongs to the place: row by row, left to right 1, 2, 3… (owner 07-12-2026). Pieces stay on their place when the rows, the seed
  // size or the moly change, else go to the nearest free one; the rest do not fit (warned, never dropped silently)
  const { slots, placed, overflow } = useMemo(() => fillHolder(cells, layout), [cells, layout]);
  const empty = slots.length - placed.length;
  const setHolder = (next: FullCell[], l?: Layout | null) => { setErr(null); setCells(next); if (l !== undefined) { setRowsSet(l && l.rows.join() !== best.join() ? l.rows : null); setOff(l?.off ?? []); } };
  const usedIds = useMemo(() => new Set(cells.map((c) => c.piece_id)), [cells]);
  // the total ct can always be typed (0160); pieces weighed together at the laser have no ct of their own (0157), so the sum is then only a part of it
  const unweighed = placed.filter((c) => !(Number(c.start_weight) > 0)).length; const [typedW, setTypedW] = useDraftState(DK, 'total_weight', '');
  const typed = readWeight(typedW); const known = placed.reduce((s, c) => s + (c.start_weight ?? 0), 0);
  const totalW = typed ?? known; const ctText = typed || !unweighed ? `${totalW.toFixed(2)} ct` : known ? `${known.toFixed(2)} ct + ${unweighed} not weighed` : 'ct not known';
  // deposition area: piece length × width over the moly area (largest picked moly, else the holder size)
  const lenOf = useMemo(() => new Map([...(pieces?.seeds ?? []), ...(pieces?.blocks ?? [])].map((r) => [r[0], r[4]])), [pieces]);
  // deposition: Σ L × W of the placed pieces (seed size² when L or W is empty) over π (Ø top moly / 2)², live as pieces are added
  const dep = depositionArea(placed.map((c) => ({ length: c.start_length ?? lenOf.get(c.piece_id), width: c.start_width })), molyD, ss > 0 ? ss : undefined);
  const topD = Number(topMoly?.diameter) > 0;
  const at = (r: number, c: number) => placed.find((x) => x.row === r && x.col === c);
  // after a piece is added the picker moves on to the next empty cell (row by row), so a whole layout is scanned in one go (plan 16-12-2026)
  const [added, setAdded] = useState<string | null>(null);
  const add = (type: 'seed' | 'block', p: PieceRow) => {
    if (!picking) return;
    const here = picking; const g = slots.find((x) => x.row === here.row && x.col === here.col); if (!g) return;
    const next = nextEmptyCell(slots, here, (r, c) => !!at(r, c));
    setCells((cs) => [...cs, { cell_no: g.cell_no, row: g.row, col: g.col, x: g.x, y: g.y, piece_type: type, piece_id: p[0], piece_no: p[1],
      start_weight: p[3], start_length: p[4], start_width: p[5], start_height: p[6] }]);
    setAdded(`Added ${peShown(p[1], { machine: p[8], run: p[9], size: p[4] }).code} · cell ${g.cell_no}${next ? ' · next empty cell picked' : ' · grid full'}`);
    setPicking(next ? { row: next.row, col: next.col } : null);
  };
  // available pieces by height, size (default: the seed size ±1 mm) and a quick search (machine · run, code, ct), lowest first
  const filtering = hMin !== '' || hMax !== '' || q1.trim() !== '';
  const inRange = useMemo(() => {
    if (!pieces || !filtering) return [];
    const ok = pieceFilter({ hMin, hMax, size: sizeF === 'seed' && ss > 0 ? ss : null, q: q1 });
    const free = (r: PieceRow) => !usedIds.has(r[0]) && ok(r);
    return [...(kind !== 'block' ? pieces.seeds.filter(free).map((r) => ({ type: 'seed' as const, row: r })) : []),
            ...(kind !== 'seed' ? pieces.blocks.filter(free).map((r) => ({ type: 'block' as const, row: r })) : [])]
      .sort((a, b) => Number(a.row[6] ?? Infinity) - Number(b.row[6] ?? Infinity));
  }, [pieces, filtering, hMin, hMax, kind, sizeF, ss, q1, usedIds]);
  const ticked = Object.values(tick);
  const arrange = (extra: { type: 'seed' | 'block'; row: PieceRow }[]) => {
    const all = [...placed.map((c) => ({ piece_type: c.piece_type, piece_id: c.piece_id, piece_no: c.piece_no, start_weight: c.start_weight, start_length: c.start_length, start_width: c.start_width, start_height: c.start_height, height: c.start_height })),
      ...extra.map(({ type, row }) => ({ piece_type: type, piece_id: row[0], piece_no: row[1], start_weight: row[3], start_length: row[4], start_width: row[5], start_height: row[6], height: row[6] }))];
    const out = autoArrange(all, ss, D, slots);
    if (!out) return setErr(`Too many pieces for this layout (${all.length} pieces, ${slots.length} places).`);
    setErr(null); setUndo({ layout, cells }); setCells(numberCells(out.map((c) => ({ cell_no: c.cell_no, row: c.row, col: c.col, x: c.x, y: c.y, piece_type: c.piece_type, piece_id: c.piece_id, piece_no: c.piece_no,
      start_weight: c.start_weight, start_length: (c as { start_length?: number | null }).start_length ?? lenOf.get(c.piece_id) ?? null, start_width: c.start_width, start_height: c.start_height })))); setTick({});
  };
  const placedH = placed.map((c) => Number(c.start_height ?? 0)); const minH = Math.min(...placedH), maxH = Math.max(...placedH);
  const shade = (h: number | null) => { if (h == null || maxH <= minH) return 'hsl(199, 89%, 40%)'; const t = (Number(h) - minH) / (maxH - minH); return `hsl(199, 89%, ${44 - t * 20}%)`; };   // 44 → 24 % light: white numbers stay ≥ 3:1

  const save = async () => {
    setErr(null);
    if (!person) return;
    if (!identMid || !identRun.trim()) return setErr('Pick the machine and the run name: the batch is known by them (e.g. PE01 MAY01-26).');
    if (dupRun) return setErr(`${identCode} ${identRun.trim().toUpperCase()} is already batch ${dupRun.batch_no ?? ''}: pick the next run no. or continue that batch.`);
    if (!sizeOk) return setErr('Seed size must be smaller than the moly (1–200 mm).');
    if (overflow.length) return setErr(`${overflow.length} piece${overflow.length === 1 ? ' does' : 's do'} not fit this moly: remove them or pick a bigger moly.`);
    if (!placed.length) return setErr('Put at least one piece in the grid.');
    if (layout.rows.some((n, r) => n > rowRoom(r, layout.rows.length, ss, D).max)) return setErr('A row runs off the moly: take places out of it.');
    if (empty) {   // the saved numbers have no gaps: the person sees the final numbers before signing
      setOff([...off, ...slots.filter((s) => !at(s.row, s.col)).map((s) => slotKey(s, layout.rows))]); setUndo({ layout, cells });
      return setErr(`${empty} empty place${empty === 1 ? '' : 's'} switched off, so the numbers now run 1–${placed.length}. Check them on the holder, then save again.`); }
    // needed details (owner 07-12-2026): the plotting photo; who made it = who signs with the PIN. Moly stacking is optional (owner 20-12-2026):
    // left blank, it is asked for at Chamber Load.
    if (!photos.length) return setErr('Take the plotting photo.');
    gate(m ? `Load batch on ${m.code}` : 'Make batch', async (who) => { await act('batch.load', { batch_id: bid, ...weightPayload('total_weight', typedW), ...(m ? { machine_id: m.id } : {}), recipe_id: recipe || null, seed_size: ss, holder_size: D,
      deposition_area_pct: dep.total && placed.length ? Math.round(dep.pct * 100) / 100 : null, layout_diagonal_mm: diag ? Number(diag) : null, moly_ids: molyIds, moly_stacking_text: stack || null,
      notes: notes.trim() || null, seed_make: seedMake.trim() || null, treatment_time: treat.trim() || null,
      layout: { rows: layout.rows, size: ss, off }, cells: placed, photos,   // x / y: mm from the holder's centre (0153)
      ident_machine_id: identMid, ident_run: identRun.trim().toUpperCase(), trial }, person!.id, undefined, undefined, { draft: DK });
    await rememberBatchMade(bid, who?.name ?? person!.name, photos).catch(() => {});
    try { localStorage.setItem(LAST_MOLIES, JSON.stringify({ top: topId, bottom: bottomId })); } catch { /* private mode */ }
    { const run = identRun.trim().toUpperCase(); offerCrop({ batchId: bid, batchNo: null, hint: { kind: 'batch', machine: identCode, run }, machine: identCode ?? null, run, photos, cycle: 1, after: true }); }   // block photos (owner 24-12-2026)
    done(); });
  };

  // origin breakdown + seed reuse count (owner 19-12-2026, PR #3): where the pieces of a new mixed / sliced batch came from
  const [reuse, setReuse] = useState<Record<string, number>>({});
  const placedIds = placed.map((c) => c.piece_id).sort().join(',');
  useEffect(() => { if (!placedIds || !navigator.onLine) return; let live = true;
    void supabase().rpc('piece_reuse_counts', { p_ids: placedIds.split(',') }).then(({ data }) => { if (live && data) setReuse(data as Record<string, number>); });
    return () => { live = false; }; }, [placedIds]);
  const origin = useMemo(() => {
    const rowOf = new Map([...(pieces?.seeds ?? []), ...(pieces?.blocks ?? [])].map((r) => [r[0], r]));
    const rows = placed.map((c) => { const r = rowOf.get(c.piece_id); return { machine: r?.[8] ?? null, run: r?.[9] ?? null }; });
    const keys = new Set(rows.map((r) => `${r.machine}|${r.run}`));
    const counts = placed.map((c) => reuse[c.piece_id]).filter((n): n is number => n != null);
    const by = new Map<number, number>(); counts.forEach((n) => by.set(n, (by.get(n) ?? 0) + 1));
    return { mixed: keys.size > 1, text: originBreakdown(rows),
      reuse: counts.length ? [...by].sort((a, b) => a[0] - b[0]).map(([n, k]) => `${k} × ${n === 0 ? 'new' : `used ${n}×`}`).join(' · ') : null };
  }, [placed, pieces, reuse]);
  const cellsLeft = Math.max(0, empty);
  // from a purchase: search its lot, every size, and tick all its available pieces that fit, ready for Auto-arrange
  const picked = useRef(false);
  useEffect(() => { if (pick && !picked.current) { setQ1(pick); setSizeF('any'); } }, [pick]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!pick || picked.current || !pieces || q1 !== pick || sizeF !== 'any') return;
    picked.current = true; setTick(Object.fromEntries(inRange.slice(0, cellsLeft).map((x) => [x.row[0], x])));
  }, [pick, pieces, q1, sizeF, inRange, cellsLeft]);
  return (
    <div className="space-y-4" data-kb-context={['Batch', identCode, identRun.trim()].filter(Boolean).join(' · ')}>
      <DraftBar draft={DK} />
      {pinEl}
      <h2 className="text-lg font-bold">{m ? `Load batch on ${m.code}` : 'Make a batch'}</h2>
      <section className="grid grid-cols-2 gap-3 rounded-2xl bg-white p-4 shadow-sm" aria-label="Batch name">
        <div className="col-span-2 flex min-w-0 items-center justify-between gap-2"><span className="text-sm font-medium">Batch name<span className="text-red-600"> *</span></span>
          {identCode && identRun.trim() ? <BatchName machine={identCode} run={identRun.trim().toUpperCase()} size="md" /> : null}</div>
        <label className="col-span-2 block text-sm font-medium">Machine
          <select className={`${input} mt-1`} value={identMid} disabled={!!m} aria-label="Machine for batch name"
            onChange={(e) => { setIdentMid(e.target.value); setIdentRun(runFor(e.target.value)); }}>
            <option value="">Pick…</option>{floor.machines.map((x) => <option key={x.id} value={x.id}>{x.code}</option>)}</select></label>
        <div className="col-span-2 text-sm font-medium">Run name
          {identMid ? <div className="mt-1"><RunPicker value={identRun} onChange={(v) => { setRunTouched(true); setIdentRun(v); }} fallback={runFor(identMid)} /></div>
            : <p className="mt-1 text-xs font-normal text-slate-500">Pick the machine first.</p>}</div>
        <p className="col-span-2 text-xs text-slate-500">Month · run no. on that machine that month · year. Everyone finds the batch by this name.</p>
        {dupRun && <p className="col-span-2 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-800" role="alert">{identCode} {identRun.trim().toUpperCase()} is already batch {dupRun.batch_no ? <PeCode no={dupRun.batch_no} hint={batchHint(dupRun)} /> : <b>saved</b>}.{' '}
          <Link href={`/batch?id=${dupRun.id}`} className="font-semibold underline">Open / continue it</Link> or pick the next run no.</p>}
        <label className="col-span-2 flex min-h-11 items-center gap-3 text-sm font-medium"><input type="checkbox" className="h-5 w-5" checked={trial} onChange={(e) => setTrial(e.target.checked)} aria-label="Trial run" />
          Trial run <span className="font-normal text-slate-500">(adds TR · kept out of production stats)</span></label>
        {identCode && identRun.trim() && <p className="col-span-2 text-sm font-semibold tabular-nums" aria-label="Batch code">{batchCode(identCode, identRun, { mixed: origin.mixed, trial })}</p>}
      </section>
      {placed.length > 0 && origin.mixed && <section className="rounded-2xl bg-white p-4 text-sm shadow-sm" aria-label="Origin breakdown">
        <h3 className="font-semibold">New mixed batch</h3><p className="mt-1 text-slate-700">{origin.text}</p>
        {origin.reuse && <p className="mt-1 text-slate-600">Seed reuse: {origin.reuse}</p>}</section>}
      <section className="grid grid-cols-2 gap-3 rounded-2xl bg-white p-4 shadow-sm">
        <label className="col-span-2 block text-sm font-medium">Recipe
          <select className={`${input} mt-1`} value={recipe} onChange={(e) => setRecipe(e.target.value)}>{floor.recipes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
        </label>
        <Num label="Seed size" unit="mm" value={seedSize} onChange={setSeedSize} />
        {topD ? <div className="text-sm font-medium" aria-label="Holder diameter">Holder Ø
            <p className="mt-1 flex h-12 items-center rounded-xl bg-slate-100 px-3 text-lg font-semibold tabular-nums">{molyD} mm</p></div>
          : <Num label="Holder Ø (until a top moly)" unit="mm" value={holderSize} onChange={setHolderSize} />}
        <p className="col-span-2 -mt-1 text-xs text-slate-500">{topD ? `Holder Ø = the top moly (${top?.moly_no ?? ''}): the grid and deposition area use it.` : 'Pick the top moly below: its Ø becomes the holder Ø.'} Pieces stay where they are when you change these.</p>
        <details className="col-span-2">
          <summary className="min-h-10 cursor-pointer text-sm font-medium text-slate-600">More details (optional)</summary>
          <div className="mt-2 grid grid-cols-2 gap-3">
            <Num label="Layout diagonal" unit="mm" value={diag} onChange={setDiag} />
            <label className="block text-sm font-medium">Seed make<input className={`${input} mt-1`} placeholder="auto: supplier" value={seedMake} onChange={(e) => setSeedMake(e.target.value)} /></label>
            <label className="block text-sm font-medium">Treatment time<input className={`${input} mt-1`} placeholder="e.g. 11:04" value={treat} onChange={(e) => setTreat(e.target.value)} /></label>
          </div>
        </details>
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <div className="mb-2 flex items-baseline justify-between gap-2"><span className="text-sm font-medium">Molies <span className="font-normal text-slate-500">(optional · confirmed at Start cycle)</span></span>
          {last && !topId && !bottomId && <button type="button" onClick={() => { setTopId(last.t?.id ?? null); holdFrom(last.t?.id ?? null); setBottomId(last.b?.id ?? null); setStackEdited(null); setOpenSlot(null); }}
            className="text-sm font-semibold text-violet-700 underline">Same as last batch</button>}</div>
        <div className="space-y-2">
          <MolyPicker label="Top moly" hint="flat, bigger · pieces sit on it" prefer="flat" molies={freeFor(topId)} value={top} onChange={(x) => setSlot('top', x)} open={openSlot === 'top'} setOpen={(v) => setOpenSlot(v ? 'top' : null)} />
          {midOn ? <MolyPicker label="Middle moly" hint="only for 3 molies" prefer="all" molies={freeFor(midId)} value={mid} onChange={(x) => { setSlot('mid', x); if (!x) setMidOn(false); }} open={openSlot === 'mid'} setOpen={(v) => setOpenSlot(v ? 'mid' : null)} />
            : <button type="button" onClick={() => { setMidOn(true); setOpenSlot('mid'); }} className="min-h-9 px-1 text-sm font-medium text-slate-500 underline">+ a middle moly</button>}
          <MolyPicker label="Bottom moly" hint="smaller, usually groove" prefer="groove" molies={freeFor(bottomId)} value={bottom} onChange={(x) => setSlot('bottom', x)} open={openSlot === 'bottom'} setOpen={(v) => setOpenSlot(v ? 'bottom' : null)} />
        </div>
        {warn && <p className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 p-2.5 text-sm text-amber-900" role="status">{warn}
          {swapWarn && <button type="button" onClick={() => { setTopId(bottomId); holdFrom(bottomId); setBottomId(topId); setStackEdited(null); }} className="rounded-full bg-white px-3 py-1 font-semibold ring-1 ring-amber-300">Swap top and bottom</button>}</p>}
        <label className="mt-3 block text-sm font-medium">Moly stacking (auto, editable · optional)
          <input className={`${input} mt-1`} value={stack} onChange={(e) => setStackEdited(e.target.value)} />
          <span className="mt-1 block text-xs font-normal text-slate-500">Written top first, as on the paper.</span>
        </label>
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <div className="mb-2 text-sm font-medium">1 · Pick pieces by height &amp; size</div>
        <div className="grid grid-cols-3 gap-2">
          <Num label="Height from" unit="mm" value={hMin} onChange={setHMin} />
          <Num label="to" unit="mm" value={hMax} onChange={setHMax} />
          <label className="block text-sm font-medium">Type<select className={`${input} mt-1`} value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            <option value="all">All</option><option value="seed">Seeds</option><option value="block">Blocks</option></select></label>
          <label className="block text-sm font-medium">Size<select className={`${input} mt-1`} value={sizeF} onChange={(e) => setSizeF(e.target.value as 'seed' | 'any')} aria-label="Size filter">
            {ss > 0 && <option value="seed">{ss}×{ss} (±1 mm)</option>}<option value="any">Any size</option></select></label>
          <label className="col-span-2 block text-sm font-medium">Search<input className={`${input} mt-1`} type="search" enterKeyHint="search" value={q1} onChange={(e) => setQ1(e.target.value)}
            placeholder="PE04 May 01, code or ct" aria-label="Search pieces to tick" /></label>
        </div>
        {filtering && <>
          <div className="mt-2 flex items-center justify-between text-sm">
            <span>{inRange.length} available{ticked.length ? ` · ${ticked.length} ticked` : ''}</span>
            <span className="flex gap-2">
              <button className="h-10 rounded-lg border border-slate-300 px-3" onClick={() => setTick(Object.fromEntries(inRange.slice(0, cellsLeft).map((x) => [x.row[0], x])))}>Tick all that fit</button>
              {ticked.length > 0 && <button className="h-10 rounded-lg border border-slate-300 px-3" onClick={() => setTick({})}>Clear</button>}
            </span>
          </div>
          <ul className="mt-1 max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
            {inRange.slice(0, 200).map((x) => (
              <li key={x.row[0]}><label className="flex min-h-12 items-center gap-3 px-3 py-1.5">
                <input type="checkbox" className="h-6 w-6" checked={!!tick[x.row[0]]} onChange={(e) => setTick((t) => { const nt = { ...t }; if (e.target.checked) nt[x.row[0]] = x; else delete nt[x.row[0]]; return nt; })} />
                <span className="w-14 text-lg font-bold">{x.row[6]}</span>
                <span className="min-w-0 flex-1"><PeCode no={x.row[1]} hint={{ machine: x.row[8], run: x.row[9], size: x.row[4] }} />
                  <span className="block text-xs text-slate-500">{x.type} · {x.row[3] ?? '—'} ct · {x.row[4] ?? '—'} × {x.row[5] ?? '—'} mm</span></span>
              </label></li>))}
            {!inRange.length && <li className="p-3 text-sm text-slate-500">No available pieces match these filters.</li>}
          </ul>
          <button disabled={!ticked.length} onClick={() => arrange(ticked)} className="mt-2 h-14 w-full rounded-2xl bg-sky-700 font-semibold text-white disabled:opacity-40">
            Auto-place {ticked.length + placed.length} pcs · lowest in centre, highest at edge</button>
        </>}
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <div className="mb-2 flex items-baseline justify-between">
          <span className="text-sm font-medium">2 · Holder · tap an empty place to add a piece</span>
          <span className="text-sm font-semibold">{placed.length} pcs{placed.length ? ` · ${ctText}` : ''}</span>
        </div>
        {(() => {   // lab seeds (sliced / seed removed) need facing at the laser and polish on both sides before cycle 1 (owner 06-12-2026)
          const lab = placed.filter((c) => c.piece_type === 'seed' && (pieces?.seeds ?? []).find((s) => s[0] === c.piece_id)?.[7]).length;
          return lab > 0 && <p role="note" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">
            <b>{lab} lab seed{lab === 1 ? '' : 's'}</b> in this layout (sliced or seed removed): face at the laser and polish both sides before cycle 1. Purchased seeds come ready.</p>;
        })()}
        {overflow.length > 0 && <div role="alert" className="mb-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">
          This layout holds <b>{slots.length}</b> pieces: <b>{overflow.length}</b> placed piece{overflow.length === 1 ? ' does' : 's do'} not fit (<PeCodes nos={overflow.map((c) => c.piece_no)} />).
          <span className="mt-1.5 flex flex-wrap gap-2">
            <button type="button" onClick={() => setCells((cs) => cs.filter((c) => !overflow.includes(c)))} className="min-h-10 rounded-full bg-white px-3 font-semibold ring-1 ring-amber-300">Take out the {overflow.length} extra</button>
            <button type="button" onClick={() => { if (window.confirm(`Clear all ${cells.length} pieces from the grid?`)) setCells([]); }} className="min-h-10 rounded-full px-3 font-semibold text-amber-900 underline">Clear grid</button>
          </span></div>}
        {placed.length > 0 && <DepositionBar dep={dep} diameter={molyD} seed={ss} source={topD ? 'top moly' : 'holder (pick the top moly)'} />}
        {sizeOk && grid.cells.length > 0 ? (
          <div className="overflow-x-auto">
            {/* placement on the moly as on the paper drawing: (L) lower side on top, (F) front at the bottom; drawn to scale in mm */}
            <HolderEditor D={D} layout={layout} best={best} cells={cells} onChange={setHolder} undo={undo} setUndo={setUndo} label="Batch grid" picking={picking}
              look={(c) => (c.piece_type === 'seed' ? { look: 'seed', style: { fill: shade(c.start_height), color: '#fff' } } : { look: 'block' })} onEmpty={(g) => { setAdded(null); setPicking({ row: g.row, col: g.col }); }} />
            {placed.length > 1 && <button type="button" onClick={() => arrange([])} className="press mx-auto mt-2 block min-h-11 rounded-xl px-4 text-sm font-semibold text-sky-700 ring-1 ring-inset ring-slate-300">Auto-place again · lowest in centre, highest at edge</button>}
            {/* summary strip (owner 20-12-2026): pieces, carats and average height of the layout, live as pieces go in */}
            {(() => { const hs = placed.map((c) => Number(c.start_height)).filter((x) => x > 0);
              const avg = hs.length ? hs.reduce((a, b) => a + b, 0) / hs.length : null;
              return <div className="mx-auto mt-2 grid w-full max-w-[420px] grid-cols-3 gap-2" aria-label="Layout summary">
                {([['Total pieces', `${placed.length} pcs`, null], ['Total carats', typed || !unweighed ? `${totalW.toFixed(2)} ct` : '—', typed || !unweighed ? null : `${unweighed} not weighed`],
                  ['Average height', avg != null ? `${avg.toFixed(2)} mm` : '—', hs.length ? `${Math.min(...hs).toFixed(2)}–${Math.max(...hs).toFixed(2)} mm` : null]] as const).map(([k, v, sub]) => (
                  <div key={k} className="rounded-xl bg-sky-500/10 px-2 py-2 text-center ring-1 ring-inset ring-sky-500/30">
                    <div className="text-[11px] font-medium text-sky-900">{k}</div><div className="text-lg font-bold tabular-nums text-slate-900">{v}</div>
                    {sub && <div className="text-[11px] tabular-nums text-slate-600">{sub}</div>}</div>))}</div>; })()}
            <p className="mt-1 text-center text-xs font-medium text-slate-600" aria-label="Moly fit">Ø {D} mm moly · {ss}×{ss} mm · best fit {grid.cells.length} pcs{empty > 0 && placed.length > 0 ? ` · ${empty} place${empty === 1 ? '' : 's'} empty` : ''}</p>
            <p className="mt-0.5 text-center text-xs text-slate-500">Each place shows its number and the height of its piece. Darker blue = higher seed · Purple = block.{placed.length > 0 ? ` Heights ${minH.toFixed(2)}–${maxH.toFixed(2)} mm.` : ''}</p>
          </div>
        ) : <p className="text-sm text-red-600">{sizeOk ? 'No seed of this size fits the moly.' : 'Enter a seed size smaller than the moly.'}</p>}
        {placed.length > 0 && (
          <ol className="mt-3 max-h-96 divide-y divide-slate-100 overflow-y-auto text-sm" aria-label="Size of each piece">
            {/* read-only (owner 16-12-2026): size and ct come from stock; only purchase, cycle end, laser and polish change them */}
            {placed.map((c) => {
              const len = c.start_length ?? lenOf.get(c.piece_id) ?? null;
              const v = (x: number | null | undefined) => (x != null && Number(x) > 0 ? Number(x).toFixed(2) : '–');
              const miss = ([['L', len], ['W', c.start_width], ['H', c.start_height], ['ct', c.start_weight]] as const).filter(([, x]) => !(Number(x) > 0)).map(([l]) => l);
              return <li key={c.piece_id} className="flex flex-wrap items-baseline justify-between gap-x-2 py-2" aria-label={`Piece ${c.cell_no} size`}><span><b>{c.cell_no}.</b> <PeCode no={c.piece_no} /></span>
                <span className="tabular-nums text-slate-700">{v(len)} × {v(c.start_width)} × {v(c.start_height)} mm · {v(c.start_weight)} ct
                  {miss.length > 0 && <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800">missing {miss.join(', ')}</span>}</span></li>;
            })}
          </ol>)}
      </section>

      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <StartWeight value={typedW} onChange={setTypedW} calc={known || null} unweighed={unweighed}
          from={unweighed ? `${placed.length - unweighed} of ${placed.length} pieces, ${unweighed} not weighed on ${unweighed === 1 ? 'its' : 'their'} own` : `sum of ${placed.length} piece${placed.length === 1 ? '' : 's'}`}
          note={unweighed ? 'Weigh all the pieces together and type the total.' : 'Weigh all the pieces together. Left empty, the calculated weight is used.'} />
        <PhotoInput label="Plotting photo" kind="plotting" value={photos} onChange={setPhotos} required />
        <p className="text-sm text-slate-600" aria-label="Made by">Made by <b>{person?.name ?? '—'}</b> · signs with PIN when saving</p>
      </section>
      <label className="block text-sm font-medium">Notes<textarea className="mt-1 w-full rounded-xl border border-slate-300 p-3" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <button onClick={() => void save()} className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white">Save batch ({placed.length} pcs)</button>

      {picking && <PiecePicker pieces={pieces} used={usedIds} onPick={add} onClose={() => { setPicking(null); setAdded(null); }}
        cellNo={slots.find((x) => x.row === picking.row && x.col === picking.col)?.cell_no ?? 0}
        filters={{ hMin, setHMin, hMax, setHMax, kind, setKind }} seedSize={ss > 0 ? ss : undefined} note={added}
        cover={<DepositionLine n={placed.length} dep={dep} diameter={molyD} />}
        map={<HolderGrid mini D={D} size={ss} label="Grid: tap an empty cell to fill it" className="mx-auto w-32 shrink-0" onTap={(g) => { if (!at(g.row, g.col)) setPicking({ row: g.row, col: g.col }); }}
          cells={slots.map((g) => { const c = at(g.row, g.col); return { ...g, no: g.cell_no, look: c ? c.piece_type : picking.row === g.row && picking.col === g.col ? 'target' : 'empty', aria: `${c ? 'Filled' : 'Empty'} place ${g.cell_no}` }; })} />} />}
    </div>
  );
}

const PICK_MODE = 'pearl-picker-mode';
type Filters = { hMin: string; setHMin: (v: string) => void; hMax: string; setHMax: (v: string) => void; kind: Kind; setKind: (v: Kind) => void };
/** Pick the piece for a cell. Redesign plan 16-12-2026: Type / search or Scan QR (the choice is remembered), it stays open for the
 *  next cell (`note` says what was added), and it finds pieces by number, label, carat / size ("2.5", "10x10") or machine · run.
 *  Owner 16-12-2026: it opens with the keyboard closed (the keyboard comes only when the search box is tapped), the live grid (`map`)
 *  stays in view at the top, a filter bar (size · height · type) lists matching pieces lowest first without typing, and the page
 *  behind keeps its scroll position. It is a dialog: typing in it never scrolls the grid page behind it. */
export function PiecePicker({ pieces, used, onPick, onClose, cellNo, filters, hMin: h0 = '', hMax: h1 = '', seedSize, note, map, cover }: { pieces: Pieces | null; used: Set<string>;
  onPick: (t: 'seed' | 'block', p: PieceRow) => void; onClose: () => void; cellNo: number; /** shared with the page (Make a batch); else its own, starting at hMin / hMax */
  filters?: Filters; hMin?: string; hMax?: string; seedSize?: number; note?: string | null; map?: ReactNode; /** live deposition line (Make a batch) */ cover?: ReactNode }) {
  const [own, setOwn] = useState({ hMin: h0, hMax: h1, kind: 'all' as Kind });
  const { hMin, setHMin, hMax, setHMax, kind, setKind } = filters ?? { ...own, setHMin: (v: string) => setOwn((o) => ({ ...o, hMin: v })),
    setHMax: (v: string) => setOwn((o) => ({ ...o, hMax: v })), setKind: (v: Kind) => setOwn((o) => ({ ...o, kind: v })) };
  const [q, setQ] = useState(''); const ref = useRef<HTMLInputElement>(null); const nk = useNumKeys();
  const [mode, setModeRaw] = useState<'type' | 'scan'>(() => { try { return localStorage.getItem(PICK_MODE) === 'scan' ? 'scan' : 'type'; } catch { return 'type'; } });
  const setMode = (v: 'type' | 'scan') => { setModeRaw(v); try { localStorage.setItem(PICK_MODE, v); } catch { /* storage blocked */ } };
  const [fitSeed, setFitSeed] = useState(!!seedSize); const [scanMsg, setScanMsg] = useState<string | null>(null);
  const view = () => ({ top: window.visualViewport?.offsetTop ?? 0, h: window.visualViewport?.height ?? window.innerHeight });
  const [box, setBox] = useState(view);
  useEffect(() => {   // the page behind stays still (same scroll when the picker or the keyboard closes); the sheet fits what is visible
    const y = window.scrollY; const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    const vv = window.visualViewport;
    const fit = () => { setBox(view()); if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y); };
    vv?.addEventListener('resize', fit); vv?.addEventListener('scroll', fit);
    return () => { document.body.style.overflow = prev; vv?.removeEventListener('resize', fit); vv?.removeEventListener('scroll', fit);
      window.scrollTo(0, y); requestAnimationFrame(() => window.scrollTo(0, y)); };
  }, []);
  const ql = q.trim().toLowerCase();
  const results = useMemo(() => {
    if (!pieces) return [];   // no search typed: every available piece that passes the filters, lowest first
    const code = fromShortCode(q); const sz = sizeQuery(q); const lot = lotCode(q);
    // an exact search (S20243, PUR/201226/1002, PS1002) finds the piece at any size (bug 20-12-2026)
    const ok = pieceFilter({ hMin, hMax, size: fitSeed && seedSize && !exactQuery(q) ? seedSize : null, q: '' });
    const text = (r: PieceRow) => lot ? lotMatch(r, lot) : ql.length < 2 || r[1].toLowerCase().includes(ql) || r[2] === q.trim() || r[2] === code
      || (/[a-z]/i.test(q) && !!(r[8] || r[9]) && nameMatch(q, batchText(r[8], r[9])))   // "PE04 May 01" (redesign phase 2)
      || (sz ? sizeFits(r, sz[0], sz[1]) : numMatch(q, r[3], r[6], r[4], r[5]));
    const match = (r: PieceRow) => !used.has(r[0]) && ok(r) && text(r);
    const all = [...(kind !== 'seed' ? pieces.blocks.filter(match).map((r) => ['block', r] as const) : []), ...(kind !== 'block' ? pieces.seeds.filter(match).map((r) => ['seed', r] as const) : [])];
    return (ql.length < 2 ? all.sort((a, b) => Number(a[1][6] ?? Infinity) - Number(b[1][6] ?? Infinity)) : all).slice(0, 60);
  }, [pieces, ql, q, used, hMin, hMax, kind, fitSeed, seedSize]);
  // after a pick the search box gets focus back only if the person was typing (browsing by filters keeps the keyboard closed)
  const pick = (t: 'seed' | 'block', r: PieceRow) => { const typed = !!q.trim(); onPick(t, r); setQ(''); if (mode === 'type' && typed) ref.current?.focus(); };
  const byCode = (raw: string) => {   // a scanned or typed label: exact barcode / short code / number only
    const qq = normalizeScan(raw); const code = fromShortCode(qq);
    const hit = (rows: PieceRow[]) => rows.find((r) => !used.has(r[0]) && (r[2] === qq || r[2] === code || r[1] === qq));
    const b = hit(pieces?.blocks ?? []); if (b) return ['block', b] as const;
    const sd = hit(pieces?.seeds ?? []); return sd ? (['seed', sd] as const) : null;
  };
  const tab = (on: boolean) => `min-h-11 flex-1 rounded-lg text-sm font-semibold ${on ? 'bg-slate-900 text-white' : 'text-slate-700'}`;
  const chip = (on: boolean) => `min-h-10 shrink-0 rounded-full border px-3 text-sm font-medium ${on ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 text-slate-700'}`;
  const hBox = 'h-10 w-16 shrink-0 rounded-lg border border-slate-300 bg-white px-2 text-sm';
  return (
    <div className="fixed inset-x-0 z-50 flex flex-col items-center justify-end bg-slate-900/35 animate-[fadein_.2s_ease-out] sm:justify-center" style={{ top: box.top, height: box.h }}
      role="dialog" aria-modal="true" aria-label={`Cell ${cellNo}: which piece?`}>
      <div className="flex w-full max-w-lg flex-col glass-sheet sheet-up rounded-t-3xl p-3 sm:rounded-3xl" style={{ height: Math.min(Math.round(box.h * 0.94), 780), background: 'var(--color-white)' }}>{/* solid: the busy grid behind never shows through */}
        <div className="flex items-center justify-between"><h3 className="text-lg font-bold">Cell {cellNo}: which piece?</h3>
          <button onClick={onClose} className="min-h-12 px-3 font-semibold text-slate-700">{note ? 'Done' : 'Cancel'}</button></div>
        <div className="kb-hide">{cover}</div>
        <div className="mb-2 flex items-center gap-3">
          <div className="kb-hide shrink-0">{map}</div>
          <div className="min-w-0 flex-1 text-sm">
            {note ? <p role="status" className="rounded-lg bg-emerald-50 px-2.5 py-1.5 font-medium text-emerald-900">{note}</p>
              : <p className="kb-hide text-slate-600">Amber = this cell.</p>}
            <p className="kb-hide mt-1 text-xs text-slate-500">Tap an empty cell on the grid to fill that one instead.</p></div>
        </div>
        <div className="kb-hide mb-2 flex gap-1 rounded-xl bg-slate-100 p-1" role="group" aria-label="How to pick">
          <button type="button" aria-pressed={mode === 'type'} onClick={() => setMode('type')} className={tab(mode === 'type')}>Type / Search</button>
          <button type="button" aria-pressed={mode === 'scan'} onClick={() => setMode('scan')} className={tab(mode === 'scan')}>Scan QR</button>
        </div>
        {mode === 'scan' ? <>
          <Scanner onNoCamera={() => setMode('type')} onCode={(c) => { const h = byCode(c); setScanMsg(h ? null : `${c}: not an available piece`); if (h) pick(h[0], h[1]); return { ok: !!h }; }} />
          {scanMsg && <p role="alert" className="mt-2 text-sm font-medium text-amber-800">{scanMsg}</p>}
        </> : <>
          <input ref={ref} className="h-12 w-full shrink-0 rounded-xl border border-slate-300 px-3 text-lg" type="search" enterKeyHint="search"
            placeholder="Number, label, PE04 May 01, 2.5 ct" aria-label="Search pieces" value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key !== 'Enter') return; e.preventDefault(); const qq = normalizeScan(q); if (qq !== q.trim()) setQ(qq);
              const hit = byCode(qq) ?? (results.length === 1 ? results[0] : undefined);
              if (hit) pick(hit[0], hit[1]); }} />
          <div className="mt-2 flex shrink-0 items-center gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Filter pieces" data-kb-nobar>
            {!!seedSize && <button type="button" aria-pressed={fitSeed} onClick={() => setFitSeed((v) => !v)} className={chip(fitSeed)}>{seedSize}×{seedSize}</button>}
            <input className={hBox} {...nk} placeholder="h min" aria-label="Height from (mm)" value={hMin} onChange={(e) => setHMin(e.target.value)} />
            <span aria-hidden className="text-slate-500">–</span>
            <input className={hBox} {...nk} placeholder="max" aria-label="Height to (mm)" value={hMax} onChange={(e) => setHMax(e.target.value)} />
            {(['all', 'seed', 'block'] as const).map((k) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={chip(kind === k)}>
              {k === 'all' ? 'All' : k === 'seed' ? 'Seed' : 'Block'}</button>)}
          </div>
          {!pieces && <p className="mt-3 text-sm text-amber-700">Piece list not downloaded yet. Connect to internet once.</p>}
          <ul className="mt-1 min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto overscroll-contain" aria-label="Matching pieces">
            {results.map(([t, r]) => (
              <li key={r[0]} className="flex items-center gap-2"><button onClick={() => pick(t, r)} className="flex min-h-14 min-w-0 flex-1 items-center py-2 text-left">
                <span className="min-w-0 flex-1">
                <span className={`mr-2 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase text-white ${t === 'seed' ? 'bg-sky-700' : 'bg-violet-700'}`}>{t}</span>
                <PeCode no={r[1]} hint={{ machine: r[8], run: r[9], size: r[4] }} />

                <span className="block text-xs text-slate-600">h <b>{r[6] ?? '—'}</b> · {r[3] ?? '—'} ct · {r[4] ?? '—'} × {r[5] ?? '—'} mm</span>
                {r[7] && <span className="mt-0.5 block text-xs font-medium text-amber-800">Lab seed · {r[7]}</span>}</span></button>
                <PhotoPeek kind={t} id={r[0]} label={peShown(r[1]).code} /></li>))}
            {!results.length && pieces && <li className="py-4 text-sm text-slate-500">No available piece matches.</li>}
          </ul>
        </>}
      </div>
    </div>
  );
}

/** Deposition area bar: how much of the moly the pieces cover. */
export const LOW_DEPOSITION = 60;   // below this the layout has too few pieces for the same power and gas (owner 04-12-2026)
const mm2 = (v: number) => Math.round(v).toLocaleString('en-IN');
/** one line for the piece picker: "32 pcs · 63.7 % deposition · 3,200 / 5,027 mm² on Ø 80 mm" (owner 16-12-2026) */
export function DepositionLine({ n, dep, diameter }: { n: number; dep: ReturnType<typeof depositionArea>; diameter: number }) {
  const low = n > 0 && dep.pct < LOW_DEPOSITION;
  return <p className="mb-2 text-sm tabular-nums text-slate-700" aria-live="polite" aria-label="Deposition now">
    <b>{n} pcs</b> · <b className={low ? 'text-amber-800' : 'text-emerald-800'}>{dep.pct.toFixed(1)} %</b> deposition · {mm2(dep.area)} / {mm2(dep.total)} mm² on Ø {diameter} mm</p>;
}
export function DepositionBar({ dep, diameter, approx, source = 'moly', seed }: { dep: ReturnType<typeof depositionArea>; diameter: number; approx?: boolean; source?: string; seed?: number }) {
  const pct = Math.min(100, dep.pct); const low = dep.pct < LOW_DEPOSITION;
  // no L × W and no seed size: nothing to work out, so no fake 0.0 % and no false "below 60 %" (owner 21-12-2026)
  if (dep.missing > 0 && dep.area === 0) return (
    <div className="mb-3 rounded-xl bg-slate-50 p-3" aria-label="Deposition area">
      <div className="flex items-baseline justify-between gap-2"><span className="text-sm font-medium">Deposition area</span><span className="text-base font-semibold text-slate-600">Size not recorded</span></div>
      <p className="mt-1 text-xs text-slate-500">{dep.missing} piece{dep.missing > 1 ? 's' : ''} without L × W and no seed size on the batch · Ø {diameter} mm {source}</p>
    </div>);
  return (
    <div className="mb-3 rounded-xl bg-slate-50 p-3" aria-label="Deposition area">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium">Deposition area</span>
        <span className="text-2xl font-bold tabular-nums">{approx ? '≈ ' : ''}{dep.pct.toFixed(1)} %</span>
      </div>
      <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-slate-200"><div className={`h-full rounded-full ${low ? 'bg-amber-500' : 'bg-emerald-600'}`} style={{ width: `${pct}%` }} /></div>
      {low && <p className="mt-1.5 text-sm font-semibold text-amber-800" role="status">Few pieces in this layout: below {LOW_DEPOSITION} %. Add pieces of the same height to use the power and gas well.</p>}
      <p className="mt-1 text-xs text-slate-500">{Math.round(dep.area).toLocaleString('en-IN')} mm² of pieces on a Ø {diameter} mm {source} ({Math.round(dep.total).toLocaleString('en-IN')} mm²)
        {dep.missing ? ` · ${dep.missing} piece${dep.missing > 1 ? 's' : ''} without size not counted` : ''}
        {dep.estimated ? ` · ${dep.estimated} piece${dep.estimated > 1 ? 's' : ''} without L × W counted as ${seed} × ${seed} mm` : ''}</p>
    </div>);
}
