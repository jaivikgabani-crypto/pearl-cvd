'use client';
import RunPicker from '@/components/RunPicker';
import { usePinGate } from '@/components/SignOff';
import { BatchName, batchName, nameMatch } from '@/components/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import Scanner from '@/components/Scanner';
import { numMatch } from '@/lib/numMatch';
import { nextEmptyCell, sizeFits, sizeQuery } from '@/lib/pieceSearch';
import Num from '@/components/Num';
import PhotoInput from '@/components/PhotoInput';
import { rememberBatchMade } from '@/lib/batchMade';
import type { PhotoRef } from '@/lib/photos';
import { act, autoArrange, type Cell, depositionArea, type Floor, gridCells, type Machine, type PieceRow, type Pieces, suggestRunNo } from '@/lib/floor';
import { uuid } from '@/lib/outbox';
import { type Moly, stackText, stackWarning } from '@/lib/moly';
import MolyPicker from './MolyPicker';
import { fromShortCode, normalizeScan, shortCode } from '@/lib/shortcode';
import { useSession } from '@/lib/session';

const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';
const LAST_MOLIES = 'pearl-last-molies';
type FullCell = Cell & { piece_id: string; start_length?: number | null };

/** Make a batch. Without a machine (Batches area, owner 03-12-2026) it waits for a machine and gets the machine code at its first start. */
export default function LoadBatch({ m, floor, pieces, done }: { m?: Machine; floor: Floor; pieces: Pieces | null; done: () => void }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate();
  const [recipe, setRecipe] = useState(floor.recipes.find((r) => r.name === 'Main Run')?.id ?? floor.recipes[0]?.id ?? '');
  const [seedSize, setSeedSize] = useState('10'); const [holderSize, setHolderSize] = useState('80');
  const [diag, setDiag] = useState('');
  // molies (owner 09-12-2026): top = flat, bigger (pieces sit on it); bottom = smaller, usually groove; a middle one only when needed
  const [topId, setTopId] = useState<string | null>(null); const [bottomId, setBottomId] = useState<string | null>(null);
  const [midId, setMidId] = useState<string | null>(null); const [midOn, setMidOn] = useState(false);
  const [openSlot, setOpenSlot] = useState<'top' | 'mid' | 'bottom' | null>('top');
  const [stackEdited, setStackEdited] = useState<string | null>(null); const [notes, setNotes] = useState('');
  const [seedMake, setSeedMake] = useState(''); const [treat, setTreat] = useState('');
  const [cells, setCells] = useState<FullCell[]>([]);
  const [picking, setPicking] = useState<{ row: number; col: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [photos, setPhotos] = useState<PhotoRef[]>([]);
  const [hMin, setHMin] = useState(''); const [hMax, setHMax] = useState(''); const [kind, setKind] = useState<'all' | 'seed' | 'block'>('all');
  const [tick, setTick] = useState<Record<string, { type: 'seed' | 'block'; row: PieceRow }>>({});
  // the batch's name (owner 10-12-2026): machine + run name, e.g. PE01 MAY01-26, given when it is made
  const runFor = (id: string) => { const mm = floor.machines.find((x) => x.id === id); return mm ? suggestRunNo(mm.code, mm.runs_this_month).replace(/^[^/]*\//, '') : ''; };
  const [identMid, setIdentMid] = useState(m?.id ?? '');
  const [identRun, setIdentRun] = useState(m ? runFor(m.id) : '');
  const identCode = floor.machines.find((x) => x.id === identMid)?.code ?? '';

  const ss = Number(seedSize), hs = Number(holderSize);
  const sizeOk = ss >= 1 && hs <= 200 && ss < hs;
  const grid = useMemo(() => gridCells(ss, hs), [ss, hs]);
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
  const setSlot = (k: 'top' | 'mid' | 'bottom', x: Moly | null) => { (k === 'top' ? setTopId : k === 'mid' ? setMidId : setBottomId)(x?.id ?? null); setStackEdited(null);
    if (x) setOpenSlot(k === 'top' && !bottomId ? 'bottom' : null); };
  const usedIds = useMemo(() => new Set(cells.map((c) => c.piece_id)), [cells]);
  const totalW = cells.reduce((s, c) => s + (c.start_weight ?? 0), 0);
  // deposition area: piece length × width over the moly area (largest picked moly, else the holder size)
  const lenOf = useMemo(() => new Map([...(pieces?.seeds ?? []), ...(pieces?.blocks ?? [])].map((r) => [r[0], r[4]])), [pieces]);
  const topMoly = topFirst[0];   // the top moly touches the pieces (owner 04-12-2026)
  const molyD = Number(topMoly?.diameter ?? 0) || hs;
  const dep = depositionArea(cells.map((c) => ({ length: c.start_length ?? lenOf.get(c.piece_id), width: c.start_width })), molyD);
  const at = (r: number, c: number) => cells.find((x) => x.row === r && x.col === c);

  // cell numbers follow the holder: first row left to right 1, 2, 3…, then the next row (owner 07-12-2026)
  const byRows = <T extends { row: number; col: number }>(cs: T[]) => [...cs].sort((a, b) => a.row - b.row || a.col - b.col).map((x, i) => ({ ...x, cell_no: i + 1 }));
  // after a piece is added the picker moves on to the next empty cell (row by row), so a whole layout is scanned in one go (plan 16-12-2026)
  const [added, setAdded] = useState<string | null>(null);
  const add = (type: 'seed' | 'block', p: PieceRow) => {
    if (!picking) return;
    const here = picking; const next = nextEmptyCell(grid.cells, here, (r, c) => !!at(r, c));
    setCells((cs) => byRows([...cs, { cell_no: cs.length + 1, row: here.row, col: here.col, piece_type: type, piece_id: p[0], piece_no: p[1],
      start_weight: p[3], start_length: p[4], start_width: p[5], start_height: p[6] }]));
    setAdded(`Added ${p[1]} · cell ${cells.length + 1}${next ? ` · next: cell ${cells.length + 2}` : ' · grid full'}`);
    setPicking(next ? { row: next.row, col: next.col } : null);
  };
  // each piece is measured when the batch is made (owner 11-12-2026): L / W / H / ct, filled from stock, can be changed
  const setDim = (no: number, k: 'start_length' | 'start_width' | 'start_height' | 'start_weight', v: string) =>
    setCells((cs) => cs.map((x) => (x.cell_no === no ? { ...x, [k]: v === '' ? null : (Number(v) as number) } : x)));
  const [dimText, setDimText] = useState<Record<string, string>>({});
  const dimVal = (c: FullCell, k: 'start_length' | 'start_width' | 'start_height' | 'start_weight') => dimText[`${c.piece_id}:${k}`] ?? (c[k] != null ? String(c[k]) : '');
  const remove = (cell: FullCell) => setCells((cs) => byRows(cs.filter((x) => x !== cell)));
  // available pieces in the height range, lowest first
  const inRange = useMemo(() => {
    if (!pieces || (hMin === '' && hMax === '')) return [];
    const lo = hMin === '' ? -Infinity : Number(hMin), hi = hMax === '' ? Infinity : Number(hMax);
    const ok = (r: PieceRow) => r[6] != null && Number(r[6]) >= lo && Number(r[6]) <= hi && !usedIds.has(r[0]);
    return [...(kind !== 'block' ? pieces.seeds.filter(ok).map((r) => ({ type: 'seed' as const, row: r })) : []),
            ...(kind !== 'seed' ? pieces.blocks.filter(ok).map((r) => ({ type: 'block' as const, row: r })) : [])]
      .sort((a, b) => Number(a.row[6]) - Number(b.row[6]));
  }, [pieces, hMin, hMax, kind, usedIds]);
  const ticked = Object.values(tick);
  const arrange = (extra: { type: 'seed' | 'block'; row: PieceRow }[]) => {
    const all = [...cells.map((c) => ({ piece_type: c.piece_type, piece_id: c.piece_id, piece_no: c.piece_no, start_weight: c.start_weight, start_length: c.start_length, start_width: c.start_width, start_height: c.start_height, height: c.start_height })),
      ...extra.map(({ type, row }) => ({ piece_type: type, piece_id: row[0], piece_no: row[1], start_weight: row[3], start_length: row[4], start_width: row[5], start_height: row[6], height: row[6] }))];
    const out = autoArrange(all, ss, hs);
    if (!out) return setErr(`Too many pieces for this holder (${all.length} pieces, ${grid.cells.length} cells).`);
    setErr(null); setCells(byRows(out.map((c) => ({ cell_no: c.cell_no, row: c.row, col: c.col, piece_type: c.piece_type, piece_id: c.piece_id, piece_no: c.piece_no,
      start_weight: c.start_weight, start_length: (c as { start_length?: number | null }).start_length ?? lenOf.get(c.piece_id) ?? null, start_width: c.start_width, start_height: c.start_height })))); setTick({});
  };
  const placedH = cells.map((c) => Number(c.start_height ?? 0)); const minH = Math.min(...placedH), maxH = Math.max(...placedH);
  const shade = (h: number | null) => { if (h == null || maxH <= minH) return '#0ea5e9'; const t = (Number(h) - minH) / (maxH - minH); return `hsl(199, 89%, ${62 - t * 30}%)`; };

  const save = async () => {
    setErr(null);
    if (!person) return;
    if (!identMid || !identRun.trim()) return setErr('Pick the machine and the run name: the batch is known by them (e.g. PE01 MAY01-26).');
    if (!sizeOk) return setErr('Seed size must be smaller than holder size (1–200).');
    if (!cells.length) return setErr('Put at least one piece in the grid.');
    // needed details (owner 07-12-2026): moly stacking and the plotting photo; who made it = who signs with the PIN
    if (!stack.trim()) return setErr('Moly stacking is needed: pick the top and bottom moly or type the stacking.');
    if (!photos.length) return setErr('Take the plotting photo.');
    const noSize = cells.filter((c) => !((c.start_length ?? 0) > 0 && (c.start_width ?? 0) > 0 && (c.start_height ?? 0) > 0 && (c.start_weight ?? 0) > 0));
    if (noSize.length) return setErr(`Enter length, width, height and ct of piece ${noSize.map((c) => c.cell_no).join(', ')}.`);
    const bid = uuid();
    gate(m ? `Load batch on ${m.code}` : 'Make batch', async (who) => { await act('batch.load', { batch_id: bid, ...(m ? { machine_id: m.id } : {}), recipe_id: recipe || null, seed_size: ss, holder_size: hs,
      deposition_area_pct: dep.total && cells.length ? Math.round(dep.pct * 100) / 100 : null, layout_diagonal_mm: diag ? Number(diag) : null, moly_ids: molyIds, moly_stacking_text: stack || null,
      notes: notes.trim() || null, seed_make: seedMake.trim() || null, treatment_time: treat.trim() || null, cells, photos,
      ident_machine_id: identMid, ident_run: identRun.trim().toUpperCase() }, person!.id);
    await rememberBatchMade(bid, who?.name ?? person!.name, photos).catch(() => {});
    try { localStorage.setItem(LAST_MOLIES, JSON.stringify({ top: topId, bottom: bottomId })); } catch { /* private mode */ }
    done(); });
  };

  const n = grid.n; const S = 36;
  return (
    <div className="space-y-4">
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
          {identMid ? <div className="mt-1"><RunPicker value={identRun} onChange={setIdentRun} fallback={runFor(identMid)} /></div>
            : <p className="mt-1 text-xs font-normal text-slate-500">Pick the machine first.</p>}</div>
        <p className="col-span-2 text-xs text-slate-500">Month · run no. on that machine that month · year. Everyone finds the batch by this name.</p>
      </section>
      <section className="grid grid-cols-2 gap-3 rounded-2xl bg-white p-4 shadow-sm">
        <label className="col-span-2 block text-sm font-medium">Recipe
          <select className={`${input} mt-1`} value={recipe} onChange={(e) => setRecipe(e.target.value)}>{floor.recipes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
        </label>
        <Num label="Seed size" value={seedSize} onChange={(v) => { setSeedSize(v); setCells([]); }} />
        <Num label="Holder size" value={holderSize} onChange={(v) => { setHolderSize(v); setCells([]); }} />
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
        <div className="mb-2 flex items-baseline justify-between gap-2"><span className="text-sm font-medium">Molies<span className="text-red-600"> *</span></span>
          {last && !topId && !bottomId && <button type="button" onClick={() => { setTopId(last.t?.id ?? null); setBottomId(last.b?.id ?? null); setStackEdited(null); setOpenSlot(null); }}
            className="text-sm font-semibold text-violet-700 underline">Same as last batch</button>}</div>
        <div className="space-y-2">
          <MolyPicker label="Top moly" hint="flat, bigger · pieces sit on it" prefer="flat" molies={freeFor(topId)} value={top} onChange={(x) => setSlot('top', x)} open={openSlot === 'top'} setOpen={(v) => setOpenSlot(v ? 'top' : null)} />
          {midOn ? <MolyPicker label="Middle moly" hint="only for 3 molies" prefer="all" molies={freeFor(midId)} value={mid} onChange={(x) => { setSlot('mid', x); if (!x) setMidOn(false); }} open={openSlot === 'mid'} setOpen={(v) => setOpenSlot(v ? 'mid' : null)} />
            : <button type="button" onClick={() => { setMidOn(true); setOpenSlot('mid'); }} className="min-h-9 px-1 text-sm font-medium text-slate-500 underline">+ a middle moly</button>}
          <MolyPicker label="Bottom moly" hint="smaller, usually groove" prefer="groove" molies={freeFor(bottomId)} value={bottom} onChange={(x) => setSlot('bottom', x)} open={openSlot === 'bottom'} setOpen={(v) => setOpenSlot(v ? 'bottom' : null)} />
        </div>
        {warn && <p className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 p-2.5 text-sm text-amber-900" role="status">{warn}
          {swapWarn && <button type="button" onClick={() => { setTopId(bottomId); setBottomId(topId); setStackEdited(null); }} className="rounded-full bg-white px-3 py-1 font-semibold ring-1 ring-amber-300">Swap top and bottom</button>}</p>}
        <label className="mt-3 block text-sm font-medium">Moly stacking (auto, editable)<span className="text-red-600"> *</span>
          <input className={`${input} mt-1`} value={stack} onChange={(e) => setStackEdited(e.target.value)} />
          <span className="mt-1 block text-xs font-normal text-slate-500">Written top first, as on the paper.</span>
        </label>
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <div className="mb-2 text-sm font-medium">1 · Pieces of the same height</div>
        <div className="grid grid-cols-3 gap-2">
          <Num label="Height from" unit="mm" value={hMin} onChange={setHMin} />
          <Num label="to" unit="mm" value={hMax} onChange={setHMax} />
          <label className="block text-sm font-medium">Type<select className={`${input} mt-1`} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="all">All</option><option value="seed">Seeds</option><option value="block">Blocks</option></select></label>
        </div>
        {(hMin !== '' || hMax !== '') && <>
          <div className="mt-2 flex items-center justify-between text-sm">
            <span>{inRange.length} available{ticked.length ? ` · ${ticked.length} ticked` : ''}</span>
            <span className="flex gap-2">
              <button className="h-10 rounded-lg border border-slate-300 px-3" onClick={() => setTick(Object.fromEntries(inRange.slice(0, Math.max(0, grid.cells.length - cells.length)).map((x) => [x.row[0], x])))}>Tick all that fit</button>
              {ticked.length > 0 && <button className="h-10 rounded-lg border border-slate-300 px-3" onClick={() => setTick({})}>Clear</button>}
            </span>
          </div>
          <ul className="mt-1 max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
            {inRange.slice(0, 200).map((x) => (
              <li key={x.row[0]}><label className="flex min-h-12 items-center gap-3 px-3 py-1.5">
                <input type="checkbox" className="h-6 w-6" checked={!!tick[x.row[0]]} onChange={(e) => setTick((t) => { const nt = { ...t }; if (e.target.checked) nt[x.row[0]] = x; else delete nt[x.row[0]]; return nt; })} />
                <span className="w-14 text-lg font-bold">{x.row[6]}</span>
                <span className="min-w-0 flex-1"><b>{shortCode(x.type, x.row[2])}</b> <span className="text-xs">{x.row[1]}</span><span className="block text-xs text-slate-500">{x.type} · {x.row[3] ?? '—'} ct · w {x.row[5] ?? '—'}</span></span>
              </label></li>))}
            {!inRange.length && <li className="p-3 text-sm text-slate-500">No available pieces in this height range.</li>}
          </ul>
          <button disabled={!ticked.length} onClick={() => arrange(ticked)} className="mt-2 h-14 w-full rounded-2xl bg-sky-700 font-semibold text-white disabled:opacity-40">
            Auto-arrange {ticked.length + cells.length} pcs · lowest in centre, highest at edge</button>
        </>}
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <div className="mb-2 flex items-baseline justify-between">
          <span className="text-sm font-medium">2 · Grid · tap an empty cell to add, a filled cell to remove</span>
          <span className="text-sm font-semibold">{cells.length} pcs · {totalW.toFixed(2)} ct</span>
        </div>
        {(() => {   // lab seeds (sliced / seed removed) need facing at the laser and polish on both sides before cycle 1 (owner 06-12-2026)
          const lab = cells.filter((c) => c.piece_type === 'seed' && (pieces?.seeds ?? []).find((s) => s[0] === c.piece_id)?.[7]).length;
          return lab > 0 && <p role="note" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">
            <b>{lab} lab seed{lab === 1 ? '' : 's'}</b> in this layout (sliced or seed removed): face at the laser and polish both sides before cycle 1. Purchased seeds come ready.</p>;
        })()}
        {cells.length > 0 && <DepositionBar dep={dep} diameter={molyD} source={topMoly ? 'top moly' : 'holder size (pick the molies)'} />}
        {sizeOk && n > 0 ? (
          <div className="overflow-x-auto">
            {/* placement on the moly as on the paper drawing: (L) lower side on top, (F) front at the bottom */}
            <p className="text-center text-xs font-bold tracking-wide text-slate-600" aria-label="Lower side">(L) LOWER</p>
            <svg viewBox={`0 0 ${n * S} ${n * S}`} className="mx-auto w-full max-w-[420px] touch-manipulation" role="grid" aria-label="Batch grid">
              <circle cx={(n * S) / 2} cy={(n * S) / 2} r={(n * S) / 2} style={{ fill: 'var(--color-slate-100)', stroke: 'var(--color-slate-400)' }} />
              {grid.cells.map(({ row, col }) => {
                const c = at(row, col); const sel = picking?.row === row && picking?.col === col;
                return (
                  <g key={`${row}-${col}`} onClick={() => (c ? remove(c) : (setAdded(null), setPicking({ row, col })))} role="gridcell" aria-label={c ? `Cell ${c.cell_no} ${c.piece_no}` : `Empty r${row} c${col}`} className="cursor-pointer">
                    <rect x={(col - 1) * S + 2} y={(row - 1) * S + 2} width={S - 4} height={S - 4} rx={6}
                          style={{ fill: c ? (c.piece_type === 'seed' ? shade(c.start_height) : '#8b5cf6') : sel ? '#fde68a' : 'var(--color-white)', stroke: 'var(--color-slate-500)' }} strokeWidth={1} />
                    {c && <><text x={(col - 0.5) * S} y={(row - 0.5) * S - 1} textAnchor="middle" fontSize={12} fontWeight={700} fill="#fff">{c.cell_no}</text>
                      <text x={(col - 0.5) * S} y={(row - 0.5) * S + 11} textAnchor="middle" fontSize={9} fill="#fff">{c.start_height ?? ''}</text></>}
                  </g>);
              })}
            </svg>
            <p className="text-center text-xs font-bold tracking-wide text-slate-600" aria-label="Front side">(F) FRONT</p>
            <p className="mt-1 text-center text-xs text-slate-500">Each cell shows its number and height. Darker blue = higher seed · Purple = block.{cells.length > 0 ? ` Heights ${minH.toFixed(2)}–${maxH.toFixed(2)} mm.` : ''}</p>
          </div>
        ) : <p className="text-sm text-red-600">Enter a seed size smaller than the holder size.</p>}
        {cells.length > 0 && (
          <ol className="mt-3 max-h-96 divide-y divide-slate-100 overflow-y-auto text-sm" aria-label="Size of each piece">
            {cells.map((c) => <li key={c.cell_no} className="py-2" aria-label={`Piece ${c.cell_no} size`}><span><b>{c.cell_no}.</b> {c.piece_no}</span>
              <div className="mt-1 grid grid-cols-4 gap-1.5">
                {([['start_length', 'L'], ['start_width', 'W'], ['start_height', 'H'], ['start_weight', 'Ct']] as const).map(([k, l]) => (
                  <Num key={k} label={l} ariaLabel={`Piece ${c.cell_no} ${l === 'Ct' ? 'weight (ct)' : l === 'L' ? 'length' : l === 'W' ? 'width' : 'height'}`} value={dimVal(c, k)}
                    onChange={(v: string) => { setDimText((s) => ({ ...s, [`${c.piece_id}:${k}`]: v })); setDim(c.cell_no, k, v); }} />))}
              </div></li>)}
          </ol>)}
      </section>

      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <PhotoInput label="Plotting photo" kind="plotting" value={photos} onChange={setPhotos} required />
        <p className="text-sm text-slate-600" aria-label="Made by">Made by <b>{person?.name ?? '—'}</b> · signs with PIN when saving</p>
      </section>
      <label className="block text-sm font-medium">Notes<textarea className="mt-1 w-full rounded-xl border border-slate-300 p-3" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <button onClick={() => void save()} className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white">Save batch ({cells.length} pcs)</button>

      {picking && <PiecePicker pieces={pieces} used={usedIds} onPick={add} onClose={() => { setPicking(null); setAdded(null); }} cellNo={cells.length + 1} hMin={hMin} hMax={hMax}
        seedSize={ss > 0 ? ss : undefined} note={added} />}
    </div>
  );
}

const PICK_MODE = 'pearl-picker-mode';
/** Pick the piece for a cell. Redesign plan 16-12-2026: Type / search or Scan QR (the choice is remembered), it can stay open for the
 *  next cell (`note` says what was added), and it finds pieces by number, label, carat / size ("2.5", "10x10") or the batch's seed size.
 *  It is a dialog: typing in it never scrolls the grid page behind it. */
export function PiecePicker({ pieces, used, onPick, onClose, cellNo, hMin, hMax, seedSize, note }: { pieces: Pieces | null; used: Set<string>; onPick: (t: 'seed' | 'block', p: PieceRow) => void; onClose: () => void; cellNo: number; hMin: string; hMax: string; seedSize?: number; note?: string | null }) {
  const [q, setQ] = useState(''); const ref = useRef<HTMLInputElement>(null);
  const [mode, setModeRaw] = useState<'type' | 'scan'>(() => { try { return localStorage.getItem(PICK_MODE) === 'scan' ? 'scan' : 'type'; } catch { return 'type'; } });
  const setMode = (v: 'type' | 'scan') => { setModeRaw(v); try { localStorage.setItem(PICK_MODE, v); } catch { /* storage blocked */ } };
  const [fitSeed, setFitSeed] = useState(false); const [scanMsg, setScanMsg] = useState<string | null>(null);
  const [vh, setVh] = useState<number | null>(null);
  useEffect(() => {   // the page behind stays still, and the sheet stays above the phone keyboard
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    const vv = window.visualViewport; const fit = () => setVh(vv ? vv.height : null); fit(); vv?.addEventListener('resize', fit);
    return () => { document.body.style.overflow = prev; vv?.removeEventListener('resize', fit); };
  }, []);
  const ql = q.trim().toLowerCase();
  const results = useMemo(() => {
    if (!pieces || (ql.length < 2 && !fitSeed)) return [];
    const code = fromShortCode(q); const sz = sizeQuery(q);
    const lo = hMin === '' ? -Infinity : Number(hMin), hi = hMax === '' ? Infinity : Number(hMax);
    const inH = (r: PieceRow) => hMin === '' && hMax === '' ? true : r[6] != null && Number(r[6]) >= lo && Number(r[6]) <= hi;
    const text = (r: PieceRow) => ql.length < 2 || r[1].toLowerCase().includes(ql) || r[2] === q.trim() || r[2] === code
      || (/[a-z]/i.test(q) && !!(r[8] || r[9]) && nameMatch(q, batchName(r[8], r[9])))   // "PE04 May 01" (redesign phase 2)
      || (sz ? sizeFits(r, sz[0], sz[1]) : numMatch(q, r[3], r[6], r[4], r[5]));
    const match = (r: PieceRow) => !used.has(r[0]) && inH(r) && (!fitSeed || !seedSize || sizeFits(r, seedSize, seedSize)) && text(r);
    return [...pieces.blocks.filter(match).slice(0, 25).map((r) => ['block', r] as const), ...pieces.seeds.filter(match).slice(0, 25).map((r) => ['seed', r] as const)].slice(0, 40);
  }, [pieces, ql, q, used, hMin, hMax, fitSeed, seedSize]);
  const pick = (t: 'seed' | 'block', r: PieceRow) => { onPick(t, r); setQ(''); if (mode === 'type') ref.current?.focus(); };
  const byCode = (raw: string) => {   // a scanned or typed label: exact barcode / short code / number only
    const qq = normalizeScan(raw); const code = fromShortCode(qq);
    const hit = (rows: PieceRow[]) => rows.find((r) => !used.has(r[0]) && (r[2] === qq || r[2] === code || r[1] === qq));
    const b = hit(pieces?.blocks ?? []); if (b) return ['block', b] as const;
    const sd = hit(pieces?.seeds ?? []); return sd ? (['seed', sd] as const) : null;
  };
  const tab = (on: boolean) => `min-h-11 flex-1 rounded-lg text-sm font-semibold ${on ? 'bg-slate-900 text-white' : 'text-slate-700'}`;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/35 animate-[fadein_.2s_ease-out] sm:items-center" role="dialog" aria-modal="true" aria-label={`Cell ${cellNo}: which piece?`}>
      <div className="flex max-h-[85dvh] w-full max-w-lg flex-col glass-sheet sheet-up rounded-t-3xl p-4 sm:rounded-3xl" style={vh ? { maxHeight: Math.round(vh * 0.9) } : undefined}>
        <div className="mb-2 flex items-center justify-between"><h3 className="text-lg font-bold">Cell {cellNo}: which piece?</h3>
          <button onClick={onClose} className="min-h-12 px-3 font-semibold text-slate-700">{note ? 'Done' : 'Cancel'}</button></div>
        {note && <p role="status" className="mb-2 rounded-lg bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-900">{note}</p>}
        <div className="mb-2 flex gap-1 rounded-xl bg-slate-100 p-1" role="group" aria-label="How to pick">
          <button type="button" aria-pressed={mode === 'type'} onClick={() => setMode('type')} className={tab(mode === 'type')}>Type / Search</button>
          <button type="button" aria-pressed={mode === 'scan'} onClick={() => setMode('scan')} className={tab(mode === 'scan')}>Scan QR</button>
        </div>
        {mode === 'scan' ? <>
          <Scanner onNoCamera={() => setMode('type')} onCode={(c) => { const h = byCode(c); setScanMsg(h ? null : `${c}: not an available piece`); if (h) pick(h[0], h[1]); return { ok: !!h }; }} />
          {scanMsg && <p role="alert" className="mt-2 text-sm font-medium text-amber-800">{scanMsg}</p>}
        </> : <>
          <input ref={ref} autoFocus className="h-12 w-full rounded-xl border border-slate-300 px-3 text-lg" placeholder="Number, label, 2.5 ct or 10x10" aria-label="Search pieces" value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key !== 'Enter') return; e.preventDefault(); const qq = normalizeScan(q); if (qq !== q.trim()) setQ(qq);
              const hit = byCode(qq) ?? (results.length === 1 ? results[0] : undefined);
              if (hit) pick(hit[0], hit[1]); }} />
          {!!seedSize && <button type="button" aria-pressed={fitSeed} onClick={() => setFitSeed((v) => !v)}
            className={`mt-2 min-h-10 self-start rounded-full border px-3 text-sm font-medium ${fitSeed ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 text-slate-700'}`}>Match seed size {seedSize} × {seedSize}</button>}
          {!pieces && <p className="mt-3 text-sm text-amber-700">Piece list not downloaded yet. Connect to internet once.</p>}
          <ul className="mt-2 flex-1 divide-y divide-slate-100 overflow-y-auto">
            {results.map(([t, r]) => (
              <li key={r[0]}><button onClick={() => pick(t, r)} className="min-h-14 w-full py-2 text-left">
                <span className={`mr-2 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase text-white ${t === 'seed' ? 'bg-sky-600' : 'bg-violet-600'}`}>{t}</span>
                <b className="mr-1">{shortCode(t, r[2])}</b><span className="font-semibold">{r[1]}</span>
                {(r[8] || r[9]) && <span className="block text-sm"><BatchName machine={r[8]} run={r[9]} /></span>}
                <span className="block text-xs text-slate-500">h <b>{r[6] ?? '—'}</b> · {r[3] ?? '—'} ct · {r[4] ?? '—'} × {r[5] ?? '—'} mm</span>
                {r[7] && <span className="mt-0.5 block text-xs font-medium text-amber-800">Lab seed · {r[7]}</span>}</button></li>))}
            {(ql.length >= 2 || fitSeed) && !results.length && pieces && <li className="py-4 text-sm text-slate-500">No available piece matches.</li>}
          </ul>
        </>}
      </div>
    </div>
  );
}

/** Deposition area bar: how much of the moly the pieces cover. */
export const LOW_DEPOSITION = 60;   // below this the layout has too few pieces for the same power and gas (owner 04-12-2026)
export function DepositionBar({ dep, diameter, approx, source = 'moly' }: { dep: ReturnType<typeof depositionArea>; diameter: number; approx?: boolean; source?: string }) {
  const pct = Math.min(100, dep.pct); const low = dep.pct < LOW_DEPOSITION;
  return (
    <div className="mb-3 rounded-xl bg-slate-50 p-3" aria-label="Deposition area">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium">Deposition area</span>
        <span className="text-2xl font-bold tabular-nums">{approx ? '≈ ' : ''}{dep.pct.toFixed(1)} %</span>
      </div>
      <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-slate-200"><div className={`h-full rounded-full ${low ? 'bg-amber-500' : 'bg-emerald-600'}`} style={{ width: `${pct}%` }} /></div>
      {low && <p className="mt-1.5 text-sm font-semibold text-amber-800" role="status">Few pieces in this layout: below {LOW_DEPOSITION} %. Add pieces of the same height to use the power and gas well.</p>}
      <p className="mt-1 text-xs text-slate-500">{Math.round(dep.area).toLocaleString('en-IN')} mm² of pieces on a Ø {diameter} mm {source} ({Math.round(dep.total).toLocaleString('en-IN')} mm²)
        {dep.missing ? ` · ${dep.missing} piece${dep.missing > 1 ? 's' : ''} without size not counted` : ''}</p>
    </div>);
}
