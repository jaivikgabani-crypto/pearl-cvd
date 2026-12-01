'use client';
import { useMemo, useRef, useState } from 'react';
import Num from '@/components/Num';
import { act, type Cell, type Floor, gridCells, type Machine, type PieceRow, type Pieces, stackingText } from '@/lib/floor';
import { uuid } from '@/lib/outbox';
import { fromShortCode, shortCode } from '@/lib/shortcode';
import { useSession } from '@/lib/session';

const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';
type FullCell = Cell & { piece_id: string };

export default function LoadBatch({ m, floor, pieces, done }: { m: Machine; floor: Floor; pieces: Pieces | null; done: () => void }) {
  const { person } = useSession();
  const [recipe, setRecipe] = useState(floor.recipes.find((r) => r.name === 'Main Run')?.id ?? floor.recipes[0]?.id ?? '');
  const [seedSize, setSeedSize] = useState('10'); const [holderSize, setHolderSize] = useState('80');
  const [dep, setDep] = useState('80'); const [diag, setDiag] = useState('');
  const [molyIds, setMolyIds] = useState<string[]>([]); const [molyQ, setMolyQ] = useState('');
  const [stackEdited, setStackEdited] = useState<string | null>(null); const [notes, setNotes] = useState('');
  const [cells, setCells] = useState<FullCell[]>([]);
  const [picking, setPicking] = useState<{ row: number; col: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const ss = Number(seedSize), hs = Number(holderSize);
  const sizeOk = ss >= 1 && hs <= 200 && ss < hs;
  const grid = useMemo(() => gridCells(ss, hs), [ss, hs]);
  const pickedMolies = molyIds.map((id) => floor.molies.find((x) => x.id === id)).filter(Boolean) as Floor['molies'];
  const stack = stackEdited ?? stackingText(pickedMolies);
  const usedIds = new Set(cells.map((c) => c.piece_id));
  const totalW = cells.reduce((s, c) => s + (c.start_weight ?? 0), 0);
  const at = (r: number, c: number) => cells.find((x) => x.row === r && x.col === c);

  const add = (type: 'seed' | 'block', p: PieceRow) => {
    if (!picking) return;
    setCells((cs) => [...cs, { cell_no: cs.length + 1, row: picking.row, col: picking.col, piece_type: type, piece_id: p[0], piece_no: p[1],
      start_weight: p[3], start_width: p[5], start_height: p[6] }]);
    setPicking(null);
  };
  const remove = (cell: FullCell) => setCells((cs) => cs.filter((x) => x !== cell).map((x, i) => ({ ...x, cell_no: i + 1 })));

  const save = async () => {
    setErr(null);
    if (!person) return;
    if (!sizeOk) return setErr('Seed size must be smaller than holder size (1–200).');
    if (!cells.length) return setErr('Put at least one piece in the grid.');
    await act('batch.load', { batch_id: uuid(), machine_id: m.id, recipe_id: recipe || null, seed_size: ss, holder_size: hs,
      deposition_area_pct: dep ? Number(dep) : null, layout_diagonal_mm: diag ? Number(diag) : null, moly_ids: molyIds, moly_stacking_text: stack || null,
      notes: notes.trim() || null, cells }, person.id);
    done();
  };

  const n = grid.n; const S = 36;
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold">Load batch on {m.code}</h2>
      <section className="grid grid-cols-2 gap-3 rounded-2xl bg-white p-4 shadow-sm">
        <label className="col-span-2 block text-sm font-medium">Recipe
          <select className={`${input} mt-1`} value={recipe} onChange={(e) => setRecipe(e.target.value)}>{floor.recipes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
        </label>
        <Num label="Seed size" value={seedSize} onChange={(v) => { setSeedSize(v); setCells([]); }} />
        <Num label="Holder size" value={holderSize} onChange={(v) => { setHolderSize(v); setCells([]); }} />
        <Num label="Deposition area" unit="%" value={dep} onChange={setDep} />
        <Num label="Layout diagonal" unit="mm" value={diag} onChange={setDiag} />
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <div className="mb-2 text-sm font-medium">Molies ({pickedMolies.length})</div>
        <div className="mb-2 flex flex-wrap gap-2">
          {pickedMolies.map((x) => <button key={x.id} onClick={() => { setMolyIds((ids) => ids.filter((i) => i !== x.id)); setStackEdited(null); }}
            className="rounded-full bg-violet-100 px-3 py-2 text-sm text-violet-900">{x.moly_no} ×</button>)}
        </div>
        <input className={input} placeholder="Search moly no (e.g. G/64)" value={molyQ} onChange={(e) => setMolyQ(e.target.value)} />
        {molyQ && <ul className="mt-1 max-h-48 overflow-y-auto rounded-xl border border-slate-200">
          {floor.molies.filter((x) => !molyIds.includes(x.id) && x.moly_no.toLowerCase().includes(molyQ.toLowerCase())).slice(0, 20).map((x) => (
            <li key={x.id}><button className="min-h-12 w-full px-3 text-left" onClick={() => { setMolyIds((ids) => [...ids, x.id]); setMolyQ(''); setStackEdited(null); }}>{x.moly_no}</button></li>))}
        </ul>}
        <label className="mt-3 block text-sm font-medium">Moly stacking (auto, editable)
          <input className={`${input} mt-1`} value={stack} onChange={(e) => setStackEdited(e.target.value)} />
        </label>
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <div className="mb-2 flex items-baseline justify-between">
          <span className="text-sm font-medium">Grid · tap a cell, then pick the piece</span>
          <span className="text-sm font-semibold">{cells.length} pcs · {totalW.toFixed(2)} ct</span>
        </div>
        {sizeOk && n > 0 ? (
          <div className="overflow-x-auto">
            <svg viewBox={`0 0 ${n * S} ${n * S}`} className="mx-auto w-full max-w-[420px] touch-manipulation" role="grid" aria-label="Batch grid">
              <circle cx={(n * S) / 2} cy={(n * S) / 2} r={(n * S) / 2} fill="#f1f5f9" stroke="#94a3b8" />
              {grid.cells.map(({ row, col }) => {
                const c = at(row, col); const sel = picking?.row === row && picking?.col === col;
                return (
                  <g key={`${row}-${col}`} onClick={() => (c ? remove(c) : setPicking({ row, col }))} role="gridcell" aria-label={c ? `Cell ${c.cell_no} ${c.piece_no}` : `Empty r${row} c${col}`} className="cursor-pointer">
                    <rect x={(col - 1) * S + 2} y={(row - 1) * S + 2} width={S - 4} height={S - 4} rx={6}
                          fill={c ? (c.piece_type === 'seed' ? '#0ea5e9' : '#8b5cf6') : sel ? '#fde68a' : '#ffffff'} stroke="#64748b" strokeWidth={1} />
                    {c && <text x={(col - 0.5) * S} y={(row - 0.5) * S + 5} textAnchor="middle" fontSize={14} fontWeight={700} fill="#fff">{c.cell_no}</text>}
                  </g>);
              })}
            </svg>
            <p className="mt-1 text-center text-xs text-slate-500">Blue = seed · Purple = block · Tap a filled cell to remove it (numbers close up).</p>
          </div>
        ) : <p className="text-sm text-red-600">Enter a seed size smaller than the holder size.</p>}
        {cells.length > 0 && (
          <ol className="mt-3 max-h-56 divide-y divide-slate-100 overflow-y-auto text-sm">
            {cells.map((c) => <li key={c.cell_no} className="flex justify-between py-1.5"><span><b>{c.cell_no}.</b> {c.piece_no}</span>
              <span className="text-slate-500">{c.start_weight ?? '—'} ct · {c.start_width ?? '—'} w · {c.start_height ?? '—'} h</span></li>)}
          </ol>)}
      </section>

      <label className="block text-sm font-medium">Notes<textarea className="mt-1 w-full rounded-xl border border-slate-300 p-3" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <button onClick={() => void save()} className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white">Save batch ({cells.length} pcs)</button>

      {picking && <PiecePicker pieces={pieces} used={usedIds} onPick={add} onClose={() => setPicking(null)} cellNo={cells.length + 1} />}
    </div>
  );
}

function PiecePicker({ pieces, used, onPick, onClose, cellNo }: { pieces: Pieces | null; used: Set<string>; onPick: (t: 'seed' | 'block', p: PieceRow) => void; onClose: () => void; cellNo: number }) {
  const [q, setQ] = useState(''); const ref = useRef<HTMLInputElement>(null);
  const ql = q.trim().toLowerCase();
  const results = useMemo(() => {
    if (!pieces || ql.length < 2) return [];
    const code = fromShortCode(q);
    const match = (r: PieceRow) => !used.has(r[0]) && (r[1].toLowerCase().includes(ql) || r[2] === q.trim() || r[2] === code);
    return [...pieces.blocks.filter(match).slice(0, 25).map((r) => ['block', r] as const), ...pieces.seeds.filter(match).slice(0, 25).map((r) => ['seed', r] as const)].slice(0, 40);
  }, [pieces, ql, q, used]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center">
      <div className="flex max-h-[85dvh] w-full max-w-lg flex-col rounded-t-3xl bg-white p-4 sm:rounded-3xl">
        <div className="mb-2 flex items-center justify-between"><h3 className="text-lg font-bold">Cell {cellNo}: which piece?</h3><button onClick={onClose} className="min-h-12 px-3 text-slate-500">Cancel</button></div>
        <input ref={ref} autoFocus className="h-12 w-full rounded-xl border border-slate-300 px-3 text-lg" placeholder="Code (S3684 / B3462), number or barcode" value={q} onChange={(e) => setQ(e.target.value)} />
        {!pieces && <p className="mt-3 text-sm text-amber-700">Piece list not downloaded yet. Connect to internet once.</p>}
        <ul className="mt-2 flex-1 divide-y divide-slate-100 overflow-y-auto">
          {results.map(([t, r]) => (
            <li key={r[0]}><button onClick={() => onPick(t, r)} className="min-h-14 w-full py-2 text-left">
              <span className={`mr-2 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase text-white ${t === 'seed' ? 'bg-sky-600' : 'bg-violet-600'}`}>{t}</span>
              <b className="mr-1">{shortCode(t, r[2])}</b><span className="font-semibold">{r[1]}</span>
              <span className="block text-xs text-slate-500">{r[3] ?? '—'} ct · {r[4] ?? '—'} × {r[5] ?? '—'} × {r[6] ?? '—'} mm</span></button></li>))}
          {ql.length >= 2 && !results.length && pieces && <li className="py-4 text-sm text-slate-500">No available piece matches.</li>}
        </ul>
      </div>
    </div>
  );
}
