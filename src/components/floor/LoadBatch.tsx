'use client';
import TrialAsk from '@/components/boxes/TrialAsk';
import { TRIAL_FROM_REJECT, useBatchBoxes } from '@/lib/batchBoxes';
import StickyBar from '@/components/ui/StickyBar';
import { Button } from '@/components/ui/Button';
import Sheet from '@/components/ui/Sheet';
import OwnerLooks, { useIsOwner } from '@/components/OwnerLooks';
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
import { focusNextField } from '@/lib/focus';
import { useNumKeys } from '@/lib/numkeys';
import { exactQuery, lotCode, lotMatch, nextEmptyCell, pieceFilter, sizeFits, sizeQuery } from '@/lib/pieceSearch';
import HistoryPicker from '@/components/HistoryPicker';
import { type Candidate, cyclesText } from '@/lib/runHistory';
import { avgText, oddOnes, type Pick, spread } from '@/lib/batchSources';
import { closest, leftText, middle, oddHeight, sizeOf } from '@/lib/pickPieces';
import PieceSources from './PieceSources';
import LeftBack from './LeftBack';
import NextBanner from './NextBanner';
import BulkImages from '@/components/BulkImages';
import HeightsPaste from './HeightsPaste';
import { cellRows, joined, majority, NO_PARENTS, type Parents, planOf, waiting, withWaiting } from '@/lib/nextCycle';
import { contFind } from '@/lib/continuePick';
import { flowCards } from '@/lib/flow';
import { memGet } from '@/lib/db';
import { memItem } from '@/lib/answer';
import { holdParts, holdText } from '@/lib/hold';
import { ensurePhotosUploaded, savePhoto } from '@/lib/photos';
import { standardName } from '@/lib/bulkImages';
import Num from '@/components/Num';
import { KindPill } from '@/components/KindPill';
import PhotoInput from '@/components/PhotoInput';
import { rememberBatchMade } from '@/lib/batchMade';
import type { PhotoRef } from '@/lib/photos';
import { offerCrop } from '@/lib/cropJob';
import { act, autoArrange, type Batch, batchTitle, type Cell, depositionArea, lastCycleNo, whyNotContinue, depositionHours, fillHolder, type Floor, gridCells, hhmm, type Machine, type PieceRow, type Pieces, runTaken, STATE_LABEL, suggestRunNo, batchHint } from '@/lib/floor';
import { kept } from '@/lib/keep';
import { layoutVer, type Layout, numberCells, placeCells, rowSlots, rowsOf, slotKey } from '@/lib/layout';
import { uuid } from '@/lib/outbox';
import HolderEditor from './HolderEditor';
import { ReadRows } from './RowsPanel';
import StartWeight from './StartWeight';
import { readWeight } from '@/lib/startWeight';
import PartPackets from './PartPackets';
import { ctText } from '@/lib/facts';
import { useBoxBoard, useLotOf } from '@/lib/packets';
import { holderCt, type LeftRead, packetsPayload, partPicks, readLeft } from '@/lib/partialPick';
import HolderGrid from '@/components/HolderGrid';
import { fromShortCode, normalizeScan, shortCode } from '@/lib/shortcode';
import { useSession } from '@/lib/session';
import { batchCode, originBreakdown, parseRunCode } from '@/lib/peCode';
import { supabase } from '@/lib/supabase';

const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';
/** a placed piece; x / y = where it sits on the moly (mm), so it keeps its spot when the seed size or moly changes */
type FullCell = Cell & { piece_id: string; start_length?: number | null; x: number; y: number };

/** Make a batch. Without a machine (Batches area, owner 03-12-2026) it waits for a machine and gets the machine code at its first start. */
/** pick: a purchase's lot code (PS1002) from "Make a batch from these N pieces" (owner 20-12-2026): its available pieces are put on the holder, any size */
type LoadProps = { m?: Machine; floor: Floor; pieces: Pieces | null; done: () => void; pick?: string; /** ?continue= a batch no / id (0206): its pieces are put on the holder */ cont?: string | null };
export default function LoadBatch(p: LoadProps) { return useIsOwner() ? <OwnerLooks what="Making a batch" back={p.done} /> : <LoadForm {...p} />; }
function LoadForm({ m, floor, pieces: all, done, pick, cont }: LoadProps) {
  // 0190: the laser boxes are not offered; a Rejection Box piece only after "Trial run (from Rejection Box)"
  const bx = useBatchBoxes(all); const stockOnly = bx.pieces; const [askTrial, setAskTrial] = useState<{ n: number; go: () => void } | null>(null);
  const trialFirst = (ids: string[], go: () => void) => { const n = ids.filter(bx.fromReject).length; if (!n) return false; setAskTrial({ n, go }); return true; };
  const DK = `batch:${m?.id ?? 'new'}`;   // form draft on this phone (owner 16-12-2026)
  const [bid] = useState(() => uuid());   // one id for this batch: Save tapped again after a dropped connection is the same batch, not a second one
  // 0206: one flow. Waiting batches' pieces can go on again; more than half from one batch and cycle = its next cycle
  const live = useMemo(() => (m ? [] : waiting(floor)), [floor, m]);
  const pieces = useMemo(() => {
    if (!stockOnly || !live.length) return stockOnly; const have = new Set([...stockOnly.seeds, ...stockOnly.blocks].map((r) => r[0])); const own = live.flatMap(cellRows).filter((x) => !have.has(x.row[0]));
    return { ...stockOnly, seeds: [...stockOnly.seeds, ...own.filter((x) => x.type === 'seed').map((x) => x.row)], blocks: [...stockOnly.blocks, ...own.filter((x) => x.type === 'block').map((x) => x.row)] };
  }, [stockOnly, live]);
  const { online, person, boot, can } = useSession(); const { gate, pinEl } = usePinGate(); const nk = useNumKeys();
  const [recipe, setRecipe] = useDraftState(DK, 'recipe', floor.recipes.find((r) => r.name === 'Main Run')?.id ?? floor.recipes[0]?.id ?? '');
  const [seedSize, setSeedSize] = useDraftState(DK, 'seedSize', '10'); const [holderSize, setHolderSize] = useDraftState(DK, 'holderSize', '80');
  const [diag, setDiag] = useDraftState(DK, 'diag', '');
  // the molies are picked only at Start cycle (owner 24-12-2026): here only the holder Ø the pieces are laid out on
  const [notes, setNotes] = useDraftState(DK, 'notes', '');
  const [seedMake, setSeedMake] = useDraftState(DK, 'seedMake', ''); const [treat, setTreat] = useDraftState(DK, 'treat', '');
  const [cells, setCells] = useDraftState<FullCell[]>(DK, 'cells', []);
  // the rows set by hand, e.g. 4-6-6-6-6-4 (owner 23-12-2026); null = the best fit. off = places not used
  const [rowsSet, setRowsSet] = useDraftState<number[] | null>(DK, 'rows', null); const [off, setOff] = useDraftState<string[]>(DK, 'off', []);
  // every step can be taken back, one by one: the last one is the "Undo" in the bar on top and on the holder
  const [past, setPast] = useState<{ layout: Layout; cells: FullCell[]; seed: string }[]>([]);
  // pieces moved by hand, or rows read from the photo: later pieces go to the free places and leave those where they are
  const [byHand, setByHand] = useDraftState(DK, 'byHand', false); const [sizeTyped, setSizeTyped] = useDraftState(DK, 'sizeTyped', false); const [edit, setEdit] = useState(false); const [note, setNote] = useState<string | null>(null);
  const [picking, setPicking] = useState<{ row: number; col: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [photos, setPhotos] = useDraftState<PhotoRef[]>(DK, 'photos', []);
  // the batch's name (owner 10-12-2026): machine + run name, e.g. PE01 MAY01-26. Optional here since 24-12-2026: a batch made ahead of a shutdown may not have its
  // machine yet; it then takes the name of the machine it starts on
  const runFor = (id: string) => { const mm = floor.machines.find((x) => x.id === id); return mm ? suggestRunNo(mm.code, mm.runs_this_month).replace(/^[^/]*\//, '') : ''; };
  const [identMid, setIdentMid] = useDraftState(DK, 'identMid', m?.id ?? '');
  const [identRun, setIdentRun] = useDraftState(DK, 'identRun', m ? runFor(m.id) : '');
  const mach = floor.machines.find((x) => x.id === identMid) ?? null; const identCode = mach?.code ?? '';
  /** the target machine: its next run name, and the holder it has now (its last batch) unless pieces are already laid out */
  const setMachine = (id: string) => { setIdentMid(id); setIdentRun(id ? runFor(id) : ''); setRunTouched(false); const d = Number(floor.machines.find((x) => x.id === id)?.batch?.holder_size); if (d > 0 && !cells.length) setHolderSize(String(d)); };
  const holders = useMemo(() => { const n = new Map<number, number>(); for (const b of [...floor.machines.map((x) => x.batch), ...(floor.batches ?? [])]) { const d = Number(b?.holder_size); if (d > 0) n.set(d, (n.get(d) ?? 0) + 1); }
    return [...n].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([d]) => d).sort((a, b) => a - b); }, [floor]);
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
  // the grid is the real fit on the holder, whole mm as the server keeps it
  const D = Math.floor(hs);
  const sizeOk = ss >= 1 && D <= 200 && ss < D;
  const grid = useMemo(() => gridCells(ss, D), [ss, D]);
  const best = useMemo(() => rowsOf(grid.cells), [grid]);
  const layout: Layout = useMemo(() => ({ rows: rowsSet ?? best, size: ss, off }), [rowsSet, best, ss, off]);
  // the number belongs to the place: row by row, left to right 1, 2, 3… (owner 07-12-2026). Pieces stay on their place when the rows, the seed
  // size or the moly change, else go to the nearest free one; the rest do not fit (warned, never dropped silently)
  const { slots, placed, overflow } = useMemo(() => fillHolder(cells, layout), [cells, layout]);
  const empty = slots.length - placed.length;
  const undo = past.at(-1) ?? null; const setUndo = (x: { layout: Layout; cells: FullCell[] } | null) => setPast((p) => (x ? [...p.slice(-19), { ...x, seed: seedSize }] : p.slice(0, -1)));
  const setHolder = (next: FullCell[], l?: Layout | null) => { setErr(null); setNote(null); setByHand(next.length > 0); setCells(next); if (l !== undefined) { setRowsSet(l && l.rows.join() !== best.join() ? l.rows : null); setOff(l?.off ?? []); } };
  const takeBack = () => { if (!undo) return; setErr(null); setNote(null); setSeedSize(undo.seed); setCells(undo.cells); setRowsSet(undo.layout.rows.join() === rowsOf(gridCells(Number(undo.seed), D).cells).join() ? null : undo.layout.rows); setOff(undo.layout.off ?? []); if (!undo.cells.length) setByHand(false); setPast((p) => p.slice(0, -1)); };
  /** rows read from the plotting photo (0162): the pieces go into them in their number order, left → right, top → bottom; Undo takes them back */
  const readRows = (rows: number[]) => { const s = rowSlots(rows, ss); setUndo({ layout, cells }); setHolder([...placed.map((c, i) => (s[i] ? { ...c, ...s[i] } : c)), ...overflow], { rows, size: ss, off: [] }); };
  const usedAt = useMemo(() => new Map([...overflow, ...placed].map((c) => [c.piece_id, c.cell_no])), [overflow, placed]); const usedIds = useMemo(() => new Set(usedAt.keys()), [usedAt]);
  // one total ct of all pieces is compulsory (0184); the calculated one beside it knows lots weighed together and what stays in an opened packet
  const board = useBoxBoard(), lotOf = useLotOf(); const [leftRead, setLeftRead] = useDraftState<LeftRead>(DK, 'left_ct', {}); const parts = useMemo(() => partPicks(board, usedIds), [board, usedIds]);
  const calc = holderCt(placed.map((c) => ({ id: c.piece_id, weight: c.start_weight, lot: lotOf(c.piece_id) })), parts, leftRead); const [typedW, setTypedW] = useDraftState(DK, 'total_weight', '');
  // where each free piece comes from (piece_parents, 0206); the waiting batches say it themselves
  const [server, setServer] = useState<Parents>(() => memGet<Parents>('piece_parents') ?? NO_PARENTS);
  useEffect(() => { if (!online) return; let on = true; void supabase().rpc('piece_parents').then(({ data, error }) => { if (on && !error && data) { setServer(data as Parents); memItem('piece_parents', data); } }); return () => { on = false; }; }, [online]);
  const parents = useMemo(() => withWaiting(server, live), [server, live]);
  const [asNew, setAsNew] = useDraftState(DK, 'as_new', false); const [hold, setHold] = useDraftState<Record<string, string>>(DK, 'hold', {}); const [own, setOwn] = useDraftState<Record<string, string>>(DK, 'own_ct', {}); const [vers, setVers] = useDraftState<Record<string, number>>(DK, 'vers', {});
  const top = majority([...overflow, ...placed].map((c) => c.piece_id), parents); const plan = planOf(top, live, asNew);
  const next = plan.kind === 'next' ? plan.batch : null; const after = plan.kind === 'after' ? plan.m : null;
  const inNext = useMemo(() => new Set((next?.cells ?? []).map((c) => c.piece_id!) ?? []), [next]);
  const added = next ? placed.filter((c) => !inNext.has(c.piece_id)) : []; const left = next ? (next.cells ?? []).filter((c) => !usedIds.has(c.piece_id!)) : [];
  const liveOf = useMemo(() => new Map(live.flatMap((b) => (b.cells ?? []).map((c) => [c.piece_id!, b] as const))), [live]);
  // tapping one empty place offers stock, polished batches and the batches already on the holder: never a joined chocolate's piece alone
  const pickable = useMemo(() => {
    if (!pieces || !live.length) return pieces; const polished = new Set(flowCards(floor).filter((c) => c.stage === 'polished').map((c) => c.batch.id)); const on = new Set(cells.map((c) => liveOf.get(c.piece_id)?.id));
    const ok = (r: PieceRow) => { const b = liveOf.get(r[0]); return !b || (!joined(b) && (polished.has(b.id) || on.has(b.id))); };
    return { ...pieces, seeds: pieces.seeds.filter(ok), blocks: pieces.blocks.filter(ok) };
  }, [pieces, live, floor, cells, liveOf]);
  // the piece numbers each batch had when its pieces were put on (0153)
  useEffect(() => { const need = [...new Set(placed.flatMap((c) => liveOf.get(c.piece_id) ?? []))].filter((b) => vers[b.id] == null); if (need.length) setVers((v) => ({ ...v, ...Object.fromEntries(need.map((b) => [b.id, layoutVer(b)])) })); }, [placed, liveOf]);   // eslint-disable-line react-hooks/exhaustive-deps
  const calcIds = next && !added.length && !left.length && !next.changed && next.weight_now != null ? String(next.weight_now) : '';   // nothing changed: its weight as it stands
  const weightText = typedW || calcIds;
  const typed = readWeight(weightText); const ctNow = typed ? `${typed.toFixed(2)} ct` : ctText(calc);
  // the height every piece starts with: filled in from its last laser / polish height, put right here by who measures it (0184)
  const [hText, setHText] = useDraftState<Record<string, string>>(DK, 'heights', {});
  const setHeight = (id: string, t: string) => { setErr(null); setHText((x) => ({ ...x, [id]: t })); const v = Number(t); setCells((cs) => cs.map((c) => (c.piece_id === id ? { ...c, start_height: t.trim() && v > 0 ? v : null } : c))); };
  // deposition area: piece length × width over the moly area (the holder Ø)
  const lenOf = useMemo(() => new Map([...(pieces?.seeds ?? []), ...(pieces?.blocks ?? [])].map((r) => [r[0], r[4]])), [pieces]); const stock = useMemo(() => new Map([...(pieces?.seeds ?? []), ...(pieces?.blocks ?? [])].map((r) => [r[0], r])), [pieces]);
  // deposition: Σ L × W of the placed pieces (seed size² when L or W is empty) over π (holder Ø / 2)², live as pieces are added
  const dep = depositionArea(placed.map((c) => ({ length: c.start_length ?? lenOf.get(c.piece_id), width: c.start_width })), D, ss > 0 ? ss : undefined);
  const at = (r: number, c: number) => placed.find((x) => x.row === r && x.col === c);
  // after a piece is added the picker moves on to the next empty cell (row by row), so a whole layout is scanned in one go (plan 16-12-2026)
  const [said, setAdded] = useState<string | null>(null);
  const add = (type: 'seed' | 'block', p: PieceRow) => { if (!trialFirst([p[0]], () => addOne(type, p))) addOne(type, p); };
  const addOne = (type: 'seed' | 'block', p: PieceRow) => {
    if (!picking) return;
    const here = picking; const g = slots.find((x) => x.row === here.row && x.col === here.col); if (!g) return;
    const next = nextEmptyCell(slots, here, (r, c) => !!at(r, c)); setUndo({ layout, cells }); setByHand(true);
    setCells((cs) => [...cs, { cell_no: g.cell_no, row: g.row, col: g.col, x: g.x, y: g.y, piece_type: type, piece_id: p[0], piece_no: p[1],
      start_weight: p[3], start_length: p[4], start_width: p[5], start_height: p[6] }]);
    setAdded(`Added ${peShown(p[1], { machine: p[8], run: p[9], size: p[4] }).code} · cell ${g.cell_no}${next ? ' · next empty cell picked' : ' · grid full'}`);
    setPicking(next ? { row: next.row, col: next.col } : null);
  };
  const cellOf = (c: Cell & { x: number; y: number; start_length?: number | null }): FullCell => ({ cell_no: c.cell_no, row: c.row, col: c.col, x: c.x, y: c.y, piece_type: c.piece_type, piece_id: c.piece_id!, piece_no: c.piece_no,
    start_weight: c.start_weight, start_length: c.start_length ?? lenOf.get(c.piece_id!) ?? null, start_width: c.start_width, start_height: c.start_height });
  /** lowest in the centre, highest at the edge; pieces placed by hand stay where they are and only the free places are filled */
  const arrange = (extra: Pick[], again = false): boolean => {
    // the first pieces say which seed size this batch has, unless somebody typed one
    const s0 = !cells.length && !sizeTyped ? sizeOf(extra) : null; const size = s0 && s0 < D ? s0 : ss; let to = size === ss ? slots : fillHolder([], { rows: rowsOf(gridCells(size, D).cells), size, off: [] }).slots;
    // a waiting batch's holder is full as it was plotted: a top-up opens its switched-off places, else everything is laid out afresh
    let repack = false;
    if (placed.some((c) => liveOf.has(c.piece_id)) && to.filter((x) => !at(x.row, x.col)).length < extra.length) {
      to = fillHolder(placed, { ...layout, off: [] }).slots; repack = to.filter((x) => !at(x.row, x.col)).length < extra.length;
      if (repack) { to = fillHolder([], { rows: best, size: ss, off: [] }).slots; setRowsSet(null); }
      setOff([]);
    }
    const keep = byHand && !again && !repack; const old = placed.map((c) => ({ ...c, height: c.start_height }));
    const fresh = extra.map(({ type, row }) => ({ piece_type: type, piece_id: row[0], piece_no: row[1], start_weight: row[3], start_length: row[4], start_width: row[5], start_height: row[6], height: row[6] }));
    const out = keep ? autoArrange(fresh, size, D, to.filter((x) => !at(x.row, x.col))) : autoArrange([...old, ...fresh] as typeof fresh, size, D, to);
    if (!out) { setErr(`Too many pieces for this layout (${placed.length + extra.length} pieces, ${to.length} places).`); return false; }
    setErr(null); setNote(null); setUndo({ layout, cells }); if (again) setByHand(false); if (size !== ss) { setSeedSize(String(size)); setRowsSet(null); setOff([]); }
    const all = [...(keep ? placed : []), ...out.map((c) => cellOf(c as unknown as FullCell))]; setCells([...numberCells(all), ...overflow]); return true;
  };
  const room = Math.max(0, empty, placed.some((c) => liveOf.has(c.piece_id)) ? grid.cells.length - placed.length : 0);
  /** free places for these pieces: on an empty holder they bring their own seed size */
const fits = useMemo(() => Array.from({ length: 41 }, (_, s) => (s > 1 && s < D ? gridCells(s, D).cells.length : 0)), [D]);
  const roomFor = (list: Pick[]) => { const s = !cells.length && !sizeTyped ? sizeOf(list) : null; return (s && fits[s]) || room; };
  const putPieces = (list: Pick[], left: Pick[], from: string) => { if (!arrange(list)) return false; if (from) setNote(`Added ${list.length} from ${from}${left.length ? `. ${leftText(left)}` : ''}`); return true; };
  const addPieces = (list: Pick[], left: Pick[], from: string) => !trialFirst(list.map((x) => x.row[0]), () => { putPieces(list, left, from); }) && putPieces(list, left, from);
  /** a whole waiting batch onto an empty holder, on the places it had */
  const takeBatch = (b: Batch): boolean => {
    const rows = cellRows(b); const size = Number(b.layout?.size) || Number(b.seed_size) || ss; const d = Number(b.holder_size) || D;
    setErr(null); setNote(null); if (d > 0) setHolderSize(String(d));
    // the places it has: saved ones, else the old square grid's (never packed anew just because it was picked)
    const at0 = b.layout?.rows && (b.cells ?? []).every((c) => c.x != null && c.y != null) ? (b.cells ?? []) : placeCells(b.cells ?? [], b).cells;
    setUndo({ layout, cells }); setByHand(true); setSizeTyped(true); setSeedSize(String(size)); setRowsSet(b.layout?.rows ?? rowsOf(at0)); setOff(b.layout?.off ?? []);
    setCells(at0.map((c, i) => ({ ...cellOf(c as FullCell), piece_id: c.piece_id!, x: c.x ?? 0, y: c.y ?? 0, start_length: rows[i].row[4], start_width: rows[i].row[5], start_height: rows[i].row[6] })));
    return true;
  };
  // ?continue=P1084 (a batch's own page, a start label): that batch's pieces go on, once
  const [came, setCame] = useDraftState(DK, 'cont', ''); const linked = cont ? contFind(live, cont) : null; const barred = cont && !linked ? contFind(floor.batches ?? [], cont) : null;
  useEffect(() => { if (!linked || came === linked.id) return; setCame(linked.id); setCells([]); setHold({}); setOwn({}); setTypedW(''); setAsNew(false); takeBatch(linked); }, [linked?.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const rejects = placed.filter((c) => bx.fromReject(c.piece_id));
  const placedH = placed.map((c) => Number(c.start_height ?? 0)); const minH = Math.min(...placedH), maxH = Math.max(...placedH);
  const shade = (h: number | null) => { if (h == null || maxH <= minH) return 'hsl(199, 89%, 40%)'; const t = (Number(h) - minH) / (maxH - minH); return `hsl(199, 89%, ${44 - t * 20}%)`; };   // 44 → 24 % light: white numbers stay ≥ 3:1

  const save = async () => {
    setErr(null);
    if (!person) return;
    if (!next && !after && identMid && !identRun.trim()) return setErr(`Pick the run name for ${identCode}, or leave the machine open.`);
    if (!next && !after && dupRun) return setErr(`${identCode} ${identRun.trim().toUpperCase()} is already batch ${dupRun.batch_no ?? ''}: pick the next run no. or continue that batch.`);
    if (!sizeOk) return setErr('Seed size must be smaller than the holder Ø (1–200 mm).');
    if (overflow.length) return setErr(`${overflow.length} piece${overflow.length === 1 ? ' does' : 's do'} not fit this holder: remove them or check the holder Ø.`);
    if (!placed.length) return setErr('Put at least one piece in the grid.');
    // needed details (owner 07-12-2026): the plotting photo; who made it = who signs with the PIN. The molies are asked for at Start cycle.
    if (!photos.length) return setErr('Take the plotting photo.');
    // 0184: a height for every piece and one total ct; L × W and the ct of a single piece are never asked here
    const noH = placed.filter((c) => !(Number(c.start_height) > 0)); if (noH.length) return setErr(`Enter the height of piece ${noH.map((c) => c.cell_no).join(', ')}.`);
    const badH = placed.find((c) => oddHeight(c.start_height) || Number(c.start_height) < 0.05); if (badH) return setErr(`Piece ${badH.cell_no}: ${badH.start_height} mm cannot be right. Type mm, like 3.24.`);
    if (!typed) return setErr('Weigh all the pieces together and enter the Total Starting Weight.');
    const badLeft = parts.map((x) => ({ x, r: readLeft(x, leftRead) })).find(({ r }) => r.problem); if (badLeft) return setErr(`Remaining weight in ${peShown(badLeft.x.no).code}: ${badLeft.r.problem}. Correct it, or leave it empty.`);
    // 0206: pieces of a waiting batch. Joined in one chocolate they stay together; from separate pieces any can go to a new batch
    const stuck = placed.find((c) => { const b = liveOf.get(c.piece_id); return b && b.id !== next?.id && joined(b); });
    if (stuck) return setErr(`${batchTitle(liveOf.get(stuck.piece_id)!)} is joined in one chocolate: it goes in whole, on its own. Separate it at the laser first.`);
    if (next) {
      if (joined(next) && (left.length || added.length)) return setErr('The pieces are joined in one chocolate: all of them go in, and none is added. Separate it at the laser first.');
      const open = left.filter((c) => !holdParts(hold[c.piece_id!] ?? '').tag); if (open.length) return setErr(`Left back: piece ${open.map((c) => c.cell_no).join(', ')}: tap OK or REJECT, or put it back.`);
      const light = left.filter((c) => !(Number(own[c.piece_id!]) > 0)); if (light.length) return setErr(`Left back: piece ${light.map((c) => c.cell_no).join(', ')}: weigh it on its own and enter its ct.`);   // it leaves the group (0184)
      const offNext = [...off, ...slots.filter((s) => !at(s.row, s.col)).map((s) => slotKey(s, layout.rows))];
      return gate(`Continue ${batchTitle(next)}`, async () => {
        await act('batch.next', { id: bid, batch_id: next.id, layout_version: vers[next.id] ?? layoutVer(next), total_weight: typed, ...packetsPayload(parts, leftRead),
          heights: Object.fromEntries(placed.map((c) => [c.piece_id, Number(c.start_height)])),
          hold: left.map((c) => { const h = holdParts(hold[c.piece_id!] ?? ''); return { cell_id: c.id, cell_no: c.cell_no, piece_id: c.piece_id, reason: holdText(h.tag!, h.why), weight: Number(own[c.piece_id!]) }; }),
          add: added.map((c) => ({ piece_type: c.piece_type, piece_id: c.piece_id, piece_no: c.piece_no })),
          // always sent, as for a new batch: a batch with no rows saved yet (old stock) gets them and its Ø here (31-12-2026); the server rewrites them only when they differ
          cells: placed.map((c) => ({ piece_id: c.piece_id, row: c.row, col: c.col, x: c.x, y: c.y })), layout: { rows: layout.rows, size: ss, off: offNext }, holder_size: D, photos }, person.id, undefined, undefined, { draft: DK });
        const hint = batchHint(next); offerCrop({ batchId: next.id, batchNo: next.batch_no, hint, machine: hint.machine ?? null, run: hint.run ?? null, photos, cycle: lastCycleNo(next) + 1, after: true });   // block photos (owner 24-12-2026)
        done(); });
    }
    const take = placed.filter((c) => liveOf.has(c.piece_id)).map((c) => c.piece_id);
    // a batch that goes on from a closed one keeps its machine and run name, and its cycle numbers run on
    const ident = after ? { mid: after.parent.machine_id ?? '', run: after.parent.run ?? '' } : { mid: identMid, run: identRun };
    const links = after ? { history: [after.id], history_last: after.parent.cycle } : history.length ? { history: history.map((x) => x.batch_id), history_last: Math.max(...history.map((x) => x.hi)) } : {};
    // the saved numbers have no gaps: empty places are switched off with the save, and the PIN screen shows the numbers as they will be (one Save, owner 25-12-2026)
    const offNow = empty ? [...off, ...slots.filter((s) => !at(s.row, s.col)).map((s) => slotKey(s, layout.rows))] : off; const last = fillHolder(placed, { ...layout, off: offNow }); const final = last.placed;
    gate(`${m ? `Load batch on ${m.code}` : 'Make batch'}${rejects.length ? ` · ${TRIAL_FROM_REJECT}` : ''}`, async (who) => { await act('batch.load', { batch_id: bid, total_weight: typed, heights_checked: true, ...packetsPayload(parts, leftRead), ...(m ? { machine_id: m.id } : {}), recipe_id: recipe || null, seed_size: ss, holder_size: D,
      deposition_area_pct: dep.total && placed.length ? Math.round(dep.pct * 100) / 100 : null, layout_diagonal_mm: diag ? Number(diag) : null,
      notes: notes.trim() || null, seed_make: seedMake.trim() || null, treatment_time: treat.trim() || null,
      layout: { rows: layout.rows, size: ss, off: offNow }, cells: final, photos,   // x / y: mm from the holder's centre (0153)
      ...(ident.mid && ident.run.trim() ? { ident_machine_id: ident.mid, ident_run: ident.run.trim().toUpperCase() } : {}), trial: trial || rejects.length > 0, ...(rejects.length ? { trial_from_reject: true } : {}), ...(take.length ? { take } : {}),
      ...links }, person!.id, undefined, undefined, { draft: DK });
    await rememberBatchMade(bid, who?.name ?? person!.name, photos).catch(() => {});
    { const run = ident.mid ? ident.run.trim().toUpperCase() || null : null; const code = floor.machines.find((x) => x.id === ident.mid)?.code ?? null; offerCrop({ batchId: bid, batchNo: null, hint: { kind: 'batch', machine: code, run }, machine: code, run, photos, cycle: after ? after.parent.cycle + 1 : 1, after: true }); }   // block photos (owner 24-12-2026)
    done(); }, undefined, empty ? <div className="flex items-center gap-3 rounded-xl bg-slate-500/5 p-3 text-left text-sm" aria-label="Final numbers"><HolderGrid mini D={D} size={ss} label="Numbers as they are saved" className="w-28 shrink-0" cells={final.map((c) => ({ ...c, no: c.cell_no, look: c.piece_type, aria: `Place ${c.cell_no}` }))} />
      <p><b>{final.length} pieces, numbered 1–{final.length}.</b> The {empty} empty place{empty === 1 ? ' gets' : 's get'} no number.</p></div> : undefined);
  };

  // this batch goes on from an older one, often a Kodllin batch (owner 24-12-2026): its cycles are linked, the first cycle here gets the next number and the run keeps its name
  const [history, setHistory] = useDraftState<Candidate[]>(DK, 'history', []); const [linking, setLinking] = useState(false);
  const tickHistory = (c: Candidate) => { const next = history.some((x) => x.batch_id === c.batch_id) ? history.filter((x) => x.batch_id !== c.batch_id) : [...history, c]; setHistory(next);
    const top = [...next].sort((a, b) => b.hi - a.hi)[0]; const mm = floor.machines.find((x) => x.code === top?.machine); const r = parseRunCode(top?.run); const run = `${r.key}-${r.yy}`;
    if (mm && /^[A-Z]{3}\d{2}-\d{2}$/.test(run)) { setIdentMid(mm.id); setIdentRun(run); setRunTouched(true); } };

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
    const top = [...keys].map((k) => [k, rows.filter((r) => `${r.machine}|${r.run}` === k && r.machine && r.run).length] as const).sort((a, b) => b[1] - a[1])[0];
    return { mixed: keys.size > 1, text: originBreakdown(rows), from: top?.[1] ? batchCode(...(top[0].split('|') as [string, string])).replace(' · ', ' ') : '',
      reuse: counts.length ? [...by].sort((a, b) => a[0] - b[0]).map(([n, k]) => `${k} × ${n === 0 ? 'new' : `used ${n}×`}`).join(' · ') : null };
  }, [placed, pieces, reuse]);
  // from a purchase, or from pieces ticked in Stock: they go on the holder at once, as many as fit, closest in height; Undo takes them off. Only once: the draft remembers it
  const [picked, setPicked] = useDraftState(DK, 'picked', '');
  useEffect(() => {
    if (!pick || !pieces) return; const key = pick === 'selected' ? kept<string[]>('batch.pick', []).join() : pick; if (picked === key) return; setPicked(key);
    const ids = pick === 'selected' ? new Set(kept<string[]>('batch.pick', [])) : null; const byLot = pieceFilter({ hMin: '', hMax: '', size: null, q: ids ? '' : pick }); const ok = (row: PieceRow) => !usedIds.has(row[0]) && (ids ? ids.has(row[0]) : byLot(row));
    const list: Pick[] = [...pieces.seeds.filter(ok).map((row) => ({ type: 'seed' as const, row })), ...pieces.blocks.filter(ok).map((row) => ({ type: 'block' as const, row }))]; if (!list.length) return;
    const { take, left } = closest(list, roomFor(list), middle(placed.map((c) => c.start_height))); if (take.length) addPieces(take, left, ids ? 'the ticked pieces' : `purchase ${pick}`);
  }, [pick, pieces, picked]);   // eslint-disable-line react-hooks/exhaustive-deps
  const hsOn = placed.map((c) => c.start_height); const sp = spread(hsOn); const odd = sp?.wide ? oddOnes(placed) : []; const mid = middle(hsOn); const full = slots.length ? Math.min(100, (placed.length / slots.length) * 100) : 0;
  return (
    <div className="space-y-4">
      <DraftBar draft={DK} />
      {pinEl}
      <h2 className="text-lg font-bold">{m ? `Load batch on ${m.code}` : 'Make a batch'}</h2>
      {barred && whyNotContinue(barred) && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><PeCode no={barred.batch_no} hint={batchHint(barred)} />: {whyNotContinue(barred)}</p>}
      <StickyBar label="Batch so far">
        <div className="flex items-center justify-between gap-2"><p className="min-w-0 truncate text-sm font-semibold" aria-label="Batch setup">{[next ? batchTitle(next) : after ? batchCode(after.parent.machine, after.parent.run) || 'Goes on' : identCode ? (identRun.trim() ? batchCode(identCode, identRun) : identCode) : 'Machine open', `Ø ${D || '?'}`, `${ss || '?'}×${ss || '?'} mm`].join(' · ')}</p>
          <button type="button" aria-expanded={edit} onClick={() => setEdit(!edit)} className="press -my-1 min-h-11 shrink-0 px-2 text-sm font-semibold text-slate-900 underline">{edit ? 'Close' : 'Edit'}</button></div>
        <div className="flex items-center justify-between gap-2 text-sm tabular-nums" aria-live="polite"><p className="min-w-0"><b className={`text-xl ${overflow.length ? 'text-red-700' : 'text-slate-900'}`}>{placed.length + overflow.length}</b> <span className="text-slate-600">of {slots.length}</span> · <span className="font-semibold">{placed.length ? ctNow : '0 ct'}</span>{sp && <> · <span className={`inline-block whitespace-nowrap ${sp.wide ? 'font-semibold text-amber-800' : ''}`}>{avgText(hsOn)}</span></>}</p>
          <button type="button" disabled={!undo} onClick={takeBack} className="press min-h-11 shrink-0 rounded-xl px-4 text-sm font-semibold text-slate-800 ring-1 ring-inset ring-slate-300 disabled:opacity-40">Undo</button></div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200"><div className={`h-full rounded-full ${overflow.length ? 'bg-red-600' : full === 100 ? 'bg-emerald-600' : 'bg-sky-600'}`} style={{ width: `${full}%` }} /></div>
        {note && <p role="status" className="mt-1.5 text-sm font-medium text-emerald-900">{note}</p>}
        {!note && sp?.wide && <p role="status" className="mt-1.5 text-sm font-medium text-amber-800">Heights are {sp.gap.toFixed(2)} mm apart: check they grow together.</p>}
      </StickyBar>
      <NextBanner plan={plan} top={top} asNew={asNew} onNew={(v) => { setErr(null); setAsNew(v); }} />
      {edit && <section className="ui-reveal space-y-3 rounded-2xl bg-white p-4 shadow-sm" aria-label="Machine and holder">
        {!next && !after && <><label className="block text-sm font-medium">Target machine <span className="font-normal text-slate-500">(optional)</span>
          <select className={`${input} mt-1`} value={identMid} disabled={!!m} aria-label="Target machine" onChange={(e) => setMachine(e.target.value)}>
            <option value="">Not decided yet</option>{floor.machines.map((x) => <option key={x.id} value={x.id}>{x.code} · {x.state === 'operational' && x.cycle ? `growing ${hhmm(depositionHours(x.cycle))} h` : STATE_LABEL[x.state].toLowerCase()}</option>)}</select></label>
        {identMid ? <div className="rounded-xl bg-slate-50 p-3 text-sm">
          <div className="flex min-w-0 items-center justify-between gap-2"><span className="font-medium">Batch name</span>{identRun.trim() ? <BatchName machine={identCode} run={identRun.trim().toUpperCase()} size="md" /> : null}</div>
          <details className="mt-1"><summary className="flex min-h-10 cursor-pointer items-center text-sm font-medium text-slate-900 underline">Change the run name</summary>
            <RunPicker value={identRun} onChange={(v) => { setRunTouched(true); setIdentRun(v); }} fallback={runFor(identMid)} />
            <p className="mt-1 text-xs text-slate-600">Month · run no. on that machine that month · year. Everyone finds the batch by this name.</p></details>
        </div> : <p className="text-xs text-slate-600">Without a machine the batch waits under Batches → Layout and takes its name from the machine it starts on.</p>}
        {dupRun && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-800" role="alert">{identCode} {identRun.trim().toUpperCase()} is already batch {dupRun.batch_no ? <PeCode no={dupRun.batch_no} hint={batchHint(dupRun)} /> : <b>saved</b>}.{' '}
          <Link href={`/batch?id=${dupRun.id}`} className="font-semibold underline">Open / continue it</Link> or pick the next run no.</p>}</>}
        <div className="grid grid-cols-2 gap-3">
          <Num label="Holder Ø" unit="mm" value={holderSize} onChange={setHolderSize} />
          <Num label="Seed size" unit="mm" value={seedSize} onChange={(v) => { setSizeTyped(true); setSeedSize(v); }} /></div>
        {holders.length > 1 && <div className="flex flex-wrap gap-2" role="group" aria-label="Usual holders">{holders.map((d) => <button key={d} type="button" aria-pressed={D === d} onClick={() => setHolderSize(String(d))}
          className={`min-h-11 rounded-full px-4 text-sm font-semibold tabular-nums ${D === d ? 'ui-picked' : 'text-slate-800 ring-1 ring-inset ring-slate-300'}`}>Ø {d}</button>)}</div>}
        {sizeOk && grid.cells.length > 0 ? <p className="text-sm text-slate-700" aria-label="Moly fit">Ø {D} mm takes <b className="tabular-nums text-slate-900">{grid.cells.length} pcs</b> of {ss}×{ss} mm · rows <span className="tabular-nums">{best.join('-')}</span>{mach?.batch && Number(mach.batch.holder_size) > 0 ? ` · ${identCode} has Ø ${Number(mach.batch.holder_size)} now` : ''}</p>
          : <p className="text-sm text-red-700">{sizeOk ? 'No seed of this size fits the holder.' : 'Enter a seed size smaller than the holder Ø.'}</p>}
      </section>}
      {!edit && !next && !after && dupRun && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-800" role="alert">{identCode} {identRun.trim().toUpperCase()} is already {dupRun.batch_no ? <PeCode no={dupRun.batch_no} hint={batchHint(dupRun)} /> : 'saved'}. Tap Edit and pick the next run no.</p>}

      <section className="rounded-2xl bg-white p-4 shadow-sm" aria-label="Pieces">
        <h3 className="mb-2 font-semibold">1 · Pieces</h3>
        {bx.held > 0 && <p role="note" className="mb-2 rounded-xl bg-slate-500/10 px-3 py-2 text-sm text-slate-900">{bx.held} piece{bx.held === 1 ? ' is' : 's are'} in a laser box and not offered: laser {bx.held === 1 ? 'it' : 'them'} first.</p>}
        <PieceSources floor={floor} startFolded={!!cont} live={live} parents={parents} takeBatch={takeBatch} holderEmpty={!cells.length} pieces={stockOnly} seedSize={ss} sizeFixed={cells.length > 0 || sizeTyped} used={usedAt} room={room} roomFor={roomFor} target={mid} add={addPieces} />
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <div className="mb-2 flex items-baseline justify-between">
          <h3 className="font-semibold">2 · Holder</h3>
          <span className="text-sm text-slate-600">Tap an empty place to add one piece</span>
        </div>
        {/* the plotting photo leads the layout (owner 27-12-2026): the rows below are set and checked against it */}
        <div className="mb-3 space-y-2">
          <PhotoInput label="Plotting photo" kind="plotting" value={photos} onChange={setPhotos} required />
          {sizeOk && photos.length > 0 && <ReadRows photos={photos} n={placed.length} now={layout.rows} hand={!!rowsSet} onRows={readRows} anyCount />}
        </div>
        {odd.length > 0 && <div role="status" className="mb-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">Heights do not match: piece{odd.length === 1 ? '' : 's'} <b>{odd.map((c) => `${c.cell_no} (${Number(c.start_height).toFixed(2)})`).join(', ')}</b> {odd.length === 1 ? 'is' : 'are'} far from the rest.
          <button type="button" onClick={() => { setUndo({ layout, cells }); setCells((cs) => cs.filter((c) => !odd.some((o) => o.piece_id === c.piece_id))); }} className="mt-1.5 block min-h-11 rounded-full bg-white px-3 font-semibold ring-1 ring-amber-300">Take {odd.length === 1 ? 'it' : 'them'} out</button></div>}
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
        {placed.length > 0 && <DepositionBar dep={dep} diameter={D} seed={ss} source="holder" />}
        {sizeOk && grid.cells.length > 0 ? (
          <div className="overflow-x-auto">
            {/* placement on the moly as on the paper drawing: (L) lower side on top, (F) front at the bottom; drawn to scale in mm */}
            <HolderEditor D={D} layout={layout} best={best} cells={cells} onChange={setHolder} undo={null} setUndo={setUndo} label="Batch grid" picking={picking}
              look={(c) => (c.piece_type === 'seed' ? { look: 'seed', style: { fill: shade(c.start_height), color: '#fff' } } : { look: 'block' })} onEmpty={(g) => { setAdded(null); setPicking({ row: g.row, col: g.col }); }} />
            {placed.length > 1 && <button type="button" onClick={() => arrange([], true)} className="press mx-auto mt-2 block min-h-11 rounded-xl px-4 text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-300">Auto-place again · lowest in centre, highest at edge</button>}
            {empty > 0 && placed.length > 0 && <p className="mt-1 text-center text-xs font-medium text-slate-600">{empty} place{empty === 1 ? '' : 's'} empty: {empty === 1 ? 'it gets' : 'they get'} no number when you save</p>}
            {placed.length > 0 && <p className="mt-1 text-center text-xs text-slate-500">Each place shows its number and the height of its piece. Darker blue = higher seed · Green = block.</p>}
          </div>
        ) : null}
        {placed.length > 0 && <div className="mt-3"><h4 className="text-sm font-semibold">Height of each piece (mm)</h4>
          <p className="text-xs text-slate-600">Filled in from the last laser or polish height. Check them, and correct what you measure differently.</p>
          <HeightsPaste className="mt-2" cellNos={placed.map((c) => c.cell_no)} onFill={(h) => Object.entries(h).forEach(([no, t]) => { const c = placed.find((x) => x.cell_no === Number(no)); if (c) setHeight(c.piece_id, t); })} />
          <ol className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-3" aria-label="Height of each piece">{placed.map((c) => { const row = stock.get(c.piece_id), was = row?.[6]; const moved = was != null && Number(was) > 0 && Number(c.start_height) > 0 && Math.abs(Number(was) - Number(c.start_height)) > 0.004; const bad = !(Number(c.start_height) > 0) || oddHeight(c.start_height); return (
            <li key={c.piece_id} className="min-w-0"><span className="flex min-w-0 items-baseline gap-1 text-xs"><b className="text-sm">{c.cell_no}.</b><PeCode no={c.piece_no} hint={{ machine: row?.[8], run: row?.[9], size: row?.[4] }} serial={false} /></span>
              <input {...nk} value={hText[c.piece_id] ?? (Number(c.start_height) > 0 ? Number(c.start_height).toFixed(2) : '')} onChange={(e) => setHeight(c.piece_id, e.target.value.replace(',', '.').replace(/[^0-9.]/g, ''))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); focusNextField(e.currentTarget); } }}
                enterKeyHint="next" aria-label={`Piece ${c.cell_no} height (mm)`} aria-invalid={bad} className={`mt-0.5 h-12 w-full min-w-0 rounded-xl border bg-white px-3 text-right text-lg tabular-nums ${bad ? 'border-amber-500' : 'border-slate-300'}`} />
              {moved && <span className="block text-right text-xs text-slate-900">was {Number(was).toFixed(2)}</span>}</li>); })}</ol></div>}
      </section>

      {next && <LeftBack batch={next} left={left} hold={hold} own={own} onHold={(id, t) => { setErr(null); setHold({ ...hold, [id]: t }); }} onOwn={(id, t) => { setErr(null); setOwn({ ...own, [id]: t }); }}
        onBack={(c) => { const row = cellRows(next).find((x) => x.row[0] === c.piece_id); if (row) addPieces([row], [], ''); }} />}

      {!next && placed.length > 0 && origin.mixed && <section className="rounded-2xl bg-white p-4 text-sm shadow-sm" aria-label="Origin breakdown">
        <h3 className="font-semibold">New mixed batch</h3><p className="mt-1 text-slate-700">{origin.text}</p>
        {origin.reuse && <p className="mt-1 text-slate-600">Seed reuse: {origin.reuse}</p>}</section>}

      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <h3 className="font-semibold">3 · Weight</h3>
        <StartWeight required value={weightText} onChange={(v) => { setErr(null); setTypedW(v); }} calc={calc.ct} about={calc.about} unweighed={calc.missing}
          from={calc.missing ? `${placed.length - calc.missing} of ${placed.length} pieces, ${calc.missing} not weighed` : `${placed.length} piece${placed.length === 1 ? '' : 's'}`} note="Weigh all the pieces together, once, and type the total." />
        <PartPackets parts={parts} read={leftRead} onRead={(f) => { setErr(null); setLeftRead(f); }} />
        <p className="text-sm text-slate-600" aria-label="Made by">Made by <b>{person?.name ?? '—'}</b> · signs with PIN when saving</p>
      </section>
      {/* Bulk Import Images (owner 21-12-2026): 1.jpg … go on piece #1 …, saved on each piece now (piece_add_photos), like the batch page */}
      {next && online && can('stock.purchase') && <BulkImages hint="Each photo is saved on its piece now (piece page), before the continuation."
        targets={placed.map((c) => ({ key: c.piece_id, no: c.cell_no, code: c.piece_no, label: c.piece_no, name: next.ident_machine && next.ident_run ? standardName('B', next.ident_machine, next.ident_run, String(c.cell_no).padStart(2, '0')) : standardName(next.batch_no ?? 'B', String(c.cell_no).padStart(2, '0')) }))}
        onImport={async (items) => {
          const site = boot?.site.code ?? 'SITE'; let n = 0;
          for (const it of items) {
            const c = placed.find((x) => x.piece_id === it.target.key)!; const ref = await savePhoto(it.file, site, 'piece', it.name);
            if (!(await ensurePhotosUploaded([ref.id]))) throw new Error(`${n} saved. ${it.name} couldn't upload — check Wi-Fi and import the rest again.`);
            const { error } = await supabase().rpc('piece_add_photos', { p_type: c.piece_type, p_id: c.piece_id, p_photos: [ref] });
            if (error) throw new Error(`${n} saved. #${c.cell_no}: ${error.message.replace(/_/g, ' ')}`);
            n++;
          }
          return `${n} photo(s) saved on their pieces.`;
        }} />}
      {!next && <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <h3 className="font-semibold">4 · Recipe and notes</h3>
        <label className="block text-sm font-medium">Recipe
          <select className={`${input} mt-1`} value={recipe} onChange={(e) => setRecipe(e.target.value)}>{floor.recipes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
        <label className="flex min-h-11 items-center gap-3 text-sm font-medium"><input type="checkbox" className="h-5 w-5 shrink-0" checked={trial || rejects.length > 0} disabled={rejects.length > 0} onChange={(e) => setTrial(e.target.checked)} aria-label="Trial run" />
          <span>Trial run <span className="font-normal text-slate-500">(adds TR · pieces come back as REJECT)</span></span></label>
        {rejects.length > 0 && <p role="note" className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">{TRIAL_FROM_REJECT} · piece{rejects.length === 1 ? '' : 's'} {rejects.map((c) => c.cell_no).join(', ')}</p>}
        {identCode && identRun.trim() && <p className="text-sm font-semibold tabular-nums" aria-label="Batch code">{batchCode(identCode, identRun, { mixed: origin.mixed, trial: trial || rejects.length > 0 })}</p>}
        {!after && <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-500/5 p-3" aria-label="Earlier cycles"><p className="min-w-0 text-sm">{history.length ? <><b>Goes on from</b> {history.map((h) => <span key={h.batch_id} className="mr-1 inline-block"><PeCode no={h.batch_no} hint={{ kind: 'batch', machine: h.machine, run: h.run }} serial={false} /> {cyclesText(Array.from({ length: h.hi - h.lo + 1 }, (_, i) => h.lo + i))}</span>)}<span className="block text-slate-600">The first cycle here is cycle {Math.max(...history.map((h) => h.hi)) + 1}.</span></>
          : <><b className="font-medium">Goes on from an older batch?</b><span className="block text-slate-600">Link its Kodllin cycles, so the cycle numbers run on.</span></>}</p>
          <button type="button" onClick={() => setLinking(true)} className="press min-h-11 shrink-0 rounded-xl bg-white px-4 text-sm font-semibold text-slate-800 ring-1 ring-slate-300">{history.length ? 'Change' : 'Link'}</button></div>}
        {linking && <HistoryPicker batchId={null} start={history.length ? '' : origin.from} pieces={placed.length || null} ticked={history} onTick={tickHistory} close={() => setLinking(false)}
          footer={<button type="button" onClick={() => setLinking(false)} className="h-14 w-full rounded-2xl btn-liquid text-lg font-semibold">{history.length ? `Use ${history.length} batch${history.length === 1 ? '' : 'es'}` : 'Close'}</button>} />}
        <label className="block text-sm font-medium">Notes<textarea className="mt-1 w-full rounded-xl border border-slate-300 bg-white p-3" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-slate-600">More details (optional)</summary>
          <div className="mt-2 grid grid-cols-2 gap-3">
            <Num label="Layout diagonal" unit="mm" value={diag} onChange={setDiag} />
            <label className="block text-sm font-medium">Seed make<input className={`${input} mt-1`} placeholder="auto: supplier" value={seedMake} onChange={(e) => setSeedMake(e.target.value)} /></label>
            <label className="block text-sm font-medium">Treatment time<input className={`${input} mt-1`} placeholder="e.g. 11:04" value={treat} onChange={(e) => setTreat(e.target.value)} /></label>
          </div>
        </details>
        <p className="text-xs text-slate-600">The molies are picked at Start cycle.</p>
      </section>}
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <button onClick={() => void save()} className="h-14 w-full rounded-2xl btn-liquid text-lg font-semibold">{next ? `Save cycle ${plan.kind === 'next' ? plan.m.parent.cycle + 1 : ''} (${placed.length} pcs)` : `Save batch (${placed.length} pcs)`}</button>

      {askTrial && <TrialAsk n={askTrial.n} close={() => setAskTrial(null)} onOk={() => { const go = askTrial.go; setAskTrial(null); go(); }} />}
      {picking && <PiecePicker pieces={pickable} used={usedIds} onPick={add} onClose={() => { setPicking(null); setAdded(null); }}
        cellNo={slots.find((x) => x.row === picking.row && x.col === picking.col)?.cell_no ?? 0}
        seedSize={ss > 0 ? ss : undefined} note={said}
        cover={<DepositionLine n={placed.length} dep={dep} diameter={D} />}
        map={<HolderGrid mini D={D} size={ss} label="Grid: tap an empty cell to fill it" className="mx-auto w-32 shrink-0" onTap={(g) => { if (!at(g.row, g.col)) setPicking({ row: g.row, col: g.col }); }}
          cells={slots.map((g) => { const c = at(g.row, g.col); return { ...g, no: g.cell_no, look: c ? c.piece_type : picking.row === g.row && picking.col === g.col ? 'target' : 'empty', aria: `${c ? 'Filled' : 'Empty'} place ${g.cell_no}` }; })} />} />}
    </div>
  );
}

const PICK_MODE = 'pearl-picker-mode';
type Kind = 'all' | 'seed' | 'block';
/** Pick the piece for a cell. Redesign plan 16-12-2026: Type / search or Scan QR (the choice is remembered), it stays open for the
 *  next cell (`note` says what was added), and it finds pieces by number, label, carat / size ("2.5", "10x10") or machine · run.
 *  Owner 16-12-2026: it opens with the keyboard closed (the keyboard comes only when the search box is tapped), the live grid (`map`)
 *  stays in view at the top, a filter bar (size · height · type) lists matching pieces lowest first without typing, and the page
 *  behind keeps its scroll position. It is a dialog: typing in it never scrolls the grid page behind it. */
export function PiecePicker({ pieces, used, inRun, onPick, onClose, cellNo, hMin: h0 = '', hMax: h1 = '', seedSize, note, map, cover, title }: { pieces: Pieces | null; used: Set<string>;
  onPick: (t: 'seed' | 'block', p: PieceRow) => void; onClose: () => void; cellNo: number; hMin?: string; hMax?: string; seedSize?: number; note?: string | null; map?: ReactNode; /** live deposition line (Make a batch) */ cover?: ReactNode; /** instead of "Cell 4: which piece?" */ title?: string; /** a batch's own pieces: asking for one again is "already in this run", never "not available" */ inRun?: { piece_no: string; barcode?: string | null }[] }) {
  const head = title ?? `Cell ${cellNo}: which piece?`; const { fromReject } = useBatchBoxes(null);
  const [own, setOwn] = useState({ hMin: h0, hMax: h1, kind: 'all' as Kind });
  const { hMin, setHMin, hMax, setHMax, kind, setKind } = { ...own, setHMin: (v: string) => setOwn((o) => ({ ...o, hMin: v })),
    setHMax: (v: string) => setOwn((o) => ({ ...o, hMax: v })), setKind: (v: Kind) => setOwn((o) => ({ ...o, kind: v })) };
  const [q, setQ] = useState(''); const ref = useRef<HTMLInputElement>(null); const nk = useNumKeys();
  const [mode, setModeRaw] = useState<'type' | 'scan'>(() => { try { return localStorage.getItem(PICK_MODE) === 'scan' ? 'scan' : 'type'; } catch { return 'type'; } });
  const setMode = (v: 'type' | 'scan') => { setModeRaw(v); try { localStorage.setItem(PICK_MODE, v); } catch { /* storage blocked */ } };
  const [fitSeed, setFitSeed] = useState(!!seedSize); const [scanMsg, setScanMsg] = useState<string | null>(null);
  useEffect(() => {   // the page behind stays still (same scroll when the picker or the keyboard closes); Sheet fits what is visible
    const y = window.scrollY; const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    const vv = window.visualViewport;
    const hold = () => { if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y); };
    vv?.addEventListener('resize', hold); vv?.addEventListener('scroll', hold);
    return () => { document.body.style.overflow = prev; vv?.removeEventListener('resize', hold); vv?.removeEventListener('scroll', hold);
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
  /** the number of the piece asked for, when it is already there: nothing to add, and that is not an error */
  const there = (raw: string) => {
    const qq = normalizeScan(raw); if (!qq) return null; const code = fromShortCode(qq);
    return [...(pieces?.blocks ?? []), ...(pieces?.seeds ?? [])].find((r) => used.has(r[0]) && (r[2] === qq || r[2] === code || r[1] === qq))?.[1]
      ?? inRun?.find((c) => c.piece_no === qq || (!!c.barcode && (c.barcode === qq || c.barcode === code)))?.piece_no ?? null;
  };
  const already = (no: string) => <p role="status" className="mt-2 rounded-lg bg-emerald-50 px-2.5 py-2 text-sm font-medium text-emerald-900"><PeCode no={no} /> is already {inRun ? 'in this run' : 'on the holder'}: nothing to add.</p>;
  const [scanned, setScanned] = useState<string | null>(null);
  const tab = (on: boolean) => `min-h-11 flex-1 rounded-lg text-sm font-semibold ${on ? 'ui-picked' : 'text-slate-700'}`;
  const chip = (on: boolean) => `min-h-10 shrink-0 rounded-full border px-3 text-sm font-medium ${on ? 'ui-picked' : 'border-slate-300 text-slate-700'}`;
  const hBox = 'h-10 w-16 shrink-0 rounded-lg border border-slate-300 bg-white px-2 text-sm';
  return (
    <Sheet label={head} title={head} tall onScrim={null} action={<Button kind="ghost" onClick={onClose}>{note ? 'Done' : 'Cancel'}</Button>}>
        <div className="kb-hide">{cover}</div>
        <div className="mb-2 flex items-center gap-3">
          <div className="kb-hide shrink-0">{map}</div>
          <div className="min-w-0 flex-1 text-sm">
            {note ? <p role="status" className="rounded-lg bg-emerald-50 px-2.5 py-1.5 font-medium text-emerald-900">{note}</p>
              : <p className="kb-hide text-slate-600">Amber = this {title ? 'place' : 'cell'}.</p>}
            {!title && <p className="kb-hide mt-1 text-xs text-slate-500">Tap an empty cell on the grid to fill that one instead.</p>}</div>
        </div>
        <div className="kb-hide mb-2 flex gap-1 rounded-xl bg-slate-100 p-1" role="group" aria-label="How to pick">
          <button type="button" aria-pressed={mode === 'type'} onClick={() => setMode('type')} className={tab(mode === 'type')}>Type / Search</button>
          <button type="button" aria-pressed={mode === 'scan'} onClick={() => setMode('scan')} className={tab(mode === 'scan')}>Scan QR</button>
        </div>
        {mode === 'scan' ? <>
          <Scanner onNoCamera={() => setMode('type')} onCode={(c) => { const h = byCode(c); const was = h ? null : there(c); setScanned(was); setScanMsg(h || was ? null : `${c}: not an available piece`); if (h) pick(h[0], h[1]); return { ok: !!h || !!was }; }} />
          {scanned && already(scanned)}
          {scanMsg && <p role="alert" className="mt-2 text-sm font-medium text-amber-800">{scanMsg}</p>}
        </> : <>
          <input ref={ref} className="h-12 w-full shrink-0 rounded-xl border border-slate-300 px-3 text-lg" type="search" enterKeyHint="search"
            placeholder="Number, label, PE04 May 01, 2.5 ct" aria-label="Search pieces" value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key !== 'Enter') return; e.preventDefault(); const qq = normalizeScan(q); if (qq !== q.trim()) setQ(qq);
              const hit = byCode(qq) ?? (results.length === 1 ? results[0] : undefined);
              if (hit) pick(hit[0], hit[1]); }} />
          <div className="mt-2 flex shrink-0 items-center gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Filter pieces">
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
                <KindPill kind={t} className="mr-2" />
                <PeCode no={r[1]} hint={{ machine: r[8], run: r[9], size: r[4] }} />

                <span className="block text-xs text-slate-600">h <b>{r[6] ?? '—'}</b> · {r[3] ?? '—'} ct · {r[4] ?? '—'} × {r[5] ?? '—'} mm{r[10] ? ` · ${r[10]}` : ''}</span>
                {r[7] && <span className="mt-0.5 block text-xs font-medium text-amber-800">Lab seed · {r[7]}</span>}{fromReject(r[0]) && <span className="mt-0.5 block text-xs font-semibold text-amber-800">{TRIAL_FROM_REJECT}</span>}</span></button>
                <PhotoPeek kind={t} id={r[0]} label={peShown(r[1]).code} /></li>))}
            {!results.length && pieces && <li className="py-4 text-sm text-slate-500">{there(q) ? already(there(q)!) : 'No available piece matches.'}</li>}
          </ul>
        </>}
    </Sheet>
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
