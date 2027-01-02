'use client';
// Hold, add or swap a piece of a batch that waits for its next cycle (owner 24-12-2026): the only place besides Make a batch where the pieces of a
// batch change. Start cycle just starts the batch as it is. Same right as starting a cycle; the owner only looks.
import TrialAsk from '@/components/boxes/TrialAsk';
import { useBatchBoxes } from '@/lib/batchBoxes';
import { Button } from '@/components/ui/Button';
import Sheet from '@/components/ui/Sheet';
import { useMemo, useState } from 'react';
import HoldPick from '@/components/HoldPick';
import Num from '@/components/Num';
import HolderGrid from '@/components/HolderGrid';
import { PeCode } from '@/components/PeCode';
import { usePinGate } from '@/components/SignOff';
import { Card } from '@/components/ui';
import { spread, spreadText } from '@/lib/batchSources';
import { act, type Batch, batchHint, batchTitle, batchWhere, type Cell, nextCycleNo, type PieceRow, type Pieces, serverGridCells } from '@/lib/floor';
import { type HoldTag, holdText } from '@/lib/hold';
import { freeSlots, layoutVer, placeCells } from '@/lib/layout';
import { useSession } from '@/lib/session';
import { PiecePicker } from './LoadBatch';

export type HeldPiece = { cell_id?: string; no: string | null; hold_reason?: string | null; held_at_cycle?: number | null; left?: string | null; height: number | null };
const WHY = ['Defect', 'Not suited', 'Height', 'Size'];
type Spot = { row: number; col: number; x?: number | null; y?: number | null };

/** the batch may be changed now: it waits in the lab, not final, and its pieces are separate */
export const piecesOpen = (b: Batch): 'yes' | 'joined' | 'no' => {
  if (b.status !== 'loaded' && b.status !== 'growing') return 'no';
  if (b.cycles_done > 0 && (b.last_cycle?.is_final || (b.route?.at ?? 'lab') !== 'lab' || b.last_cycle?.chocolate?.status === 'at_laser' || batchWhere({ ...b, route: b.route && { ...b.route, acid: false } }).blocked)) return 'no';   // waiting for the acid boiling is no reason: a defect is often seen right then
  return b.cycles_done > 0 && b.last_cycle?.output !== 'pieces' ? 'joined' : 'yes';
};

export default function BatchPieces({ b, held, pieces, saved }: { b: Batch; held: HeldPiece[]; pieces: Pieces | null; /** read the batch again */ saved: () => void }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate();
  const [sel, setSel] = useState<Cell | null>(null); const [spot, setSpot] = useState<Spot | null>(null); const [picking, setPicking] = useState<'swap' | 'add' | null>(null);
  const [step, setStep] = useState<'hold' | 'swap' | null>(null); const [as, setAs] = useState<HoldTag | null>(null); const [why, setWhy] = useState<string | null>(null); const [own, setOwn] = useState('');
  const bx = useBatchBoxes(pieces); const [askTrial, setAskTrial] = useState<(() => void) | null>(null); const next = nextCycleNo(b); const grown = b.cycles_done > 0; const now = b.now_heights ?? b.last_cycle?.final_heights ?? {};
  const hOf = (c: Cell) => { const v = Number(now[String(c.cell_no)] ?? c.start_height); return v > 0 ? v : null; };
  const free = useMemo<Spot[]>(() => freeSlots(b.cells ?? [], b, b.layout?.rows?.length ? [] : serverGridCells(Number(b.seed_size) || 10, Math.floor(Number(b.holder_size) || 80)).cells), [b]);
  const g = useMemo(() => placeCells([...(b.cells ?? []).map((c) => ({ row: c.row, col: c.col, x: c.x, y: c.y, c: c as Cell | null })), ...free.map((s) => ({ row: s.row, col: s.col, x: s.x, y: s.y, c: null as Cell | null }))], b, (c) => !!c.c), [b, free]);
  if (!person) return null;
  const open = piecesOpen(b); if (open === 'no') return null;
  if (open === 'joined') return <Card><h2 className="font-semibold">Hold, add or swap pieces</h2><p className="mt-1 text-sm text-slate-700">The pieces are joined in one chocolate. Separate it at the laser first, then a piece can be held or swapped here.</p></Card>;
  const hs = spread((b.cells ?? []).map(hOf)); const back = held.filter((h) => h.cell_id && !h.left && h.held_at_cycle === next);
  const close = () => { setSel(null); setSpot(null); setPicking(null); setStep(null); setAs(null); setWhy(null); setOwn(''); };
  const save = (title: string, op: 'hold' | 'unhold' | 'add' | 'swap', p: Record<string, unknown>) => gate(title, async () => {
    await act('batch.pieces', { op, batch_id: b.id, layout_version: layoutVer(b), ...p }, person.id, new Date(), undefined, { attempt: ['batch.pieces', op, p.cell_id, p.piece_id, p.row, p.col].join('|') });
    close(); saved(); });
  const put = (t: 'seed' | 'block', r: PieceRow, ok = false) => {
    const rej = bx.fromReject(r[0]); if (rej && !ok) return setAskTrial(() => () => put(t, r, true));   // 0190
    const what = { piece_type: t, piece_id: r[0], ...(rej ? { trial_from_reject: true } : {}) };
    if (picking === 'add' && spot) return save(`Add a piece · ${batchTitle(b, 'batch')}`, 'add', { row: spot.row, col: spot.col, x: spot.x ?? null, y: spot.y ?? null, ...what });
    if (picking === 'swap' && sel) save(`Swap piece ${sel.cell_no} · ${batchTitle(b, 'batch')}`, 'swap', { cell_id: sel.id, ...what, ...(as ? { reason: holdText(as, why), weight: Number(own) } : {}) });
  };
  const target = hs ? (hs.min + hs.max) / 2 : null;
  return (<>
    <Card className="space-y-3">
      <div className="flex items-baseline justify-between gap-2"><h2 className="font-semibold">Hold, add or swap pieces</h2><span className="shrink-0 text-sm tabular-nums text-slate-600"><b className="text-slate-900">{(b.cells ?? []).length} pcs</b> · {spreadText(hs)}</span></div>
      <p className="text-sm text-slate-600">Before cycle {next} starts: tap a piece to hold or swap it{free.length ? ', or an empty place to add one' : ''}.</p>
      {(b.cells ?? []).some((c) => !c.id) ? <p className="text-sm text-amber-800">This batch is still being saved. Open it again in a moment.</p>
        : <HolderGrid D={g.D} known={g.known} size={g.size} label="Pieces of this batch" className="mx-auto w-full max-w-[420px]"
          onTap={(s) => { const x = g.cells.find((c) => c.row === s.row && c.col === s.col); if (!x) return; close(); if (x.c) setSel(x.c); else { setSpot(free.find((f) => f.row === x.row && f.col === x.col) ?? null); setPicking('add'); } }}
          cells={g.cells.map((x) => ({ row: x.row, col: x.col, x: x.x, y: x.y, no: x.c?.cell_no ?? null, main: x.c ? hOf(x.c)?.toFixed(2) ?? null : null, look: x.c ? x.c.piece_type : 'empty', sel: !!x.c && x.c.id === sel?.id,
            aria: x.c ? `Piece ${x.c.cell_no}` : `Empty place, row ${x.row}` }))} />}
      {hs?.wide && <p role="status" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">Heights are {hs.gap.toFixed(2)} mm apart: check they grow together.</p>}
      {back.length > 0 && <div><h3 className="text-sm font-semibold">Held before cycle {next}</h3>
        <ul className="divide-y divide-slate-100">{back.map((h) => <li key={h.cell_id} className="flex items-center gap-3 py-2"><span className="min-w-0 flex-1">{h.no ? <PeCode no={h.no} /> : 'Piece'}<span className="block text-xs text-slate-600">{h.hold_reason}{h.height != null ? ` · ${Number(h.height).toFixed(2)} mm` : ''}</span></span>
          <button type="button" onClick={() => save(`Put back · ${batchTitle(b, 'batch')}`, 'unhold', { cell_id: h.cell_id })} className="press min-h-11 shrink-0 rounded-xl px-3 text-sm font-semibold text-slate-800 ring-1 ring-inset ring-slate-300">Put back</button></li>)}</ul>
        {/* an Admin (Deenanath) receives held pieces himself: never a handover to himself */}
        {person.role === 'admin' && <Button kind="secondary" full href={`/hold/custody?pick=${back.map((h) => h.cell_id).join(',')}`}>Receive directly to Vault</Button>}</div>}
      {grown && (b.changed?.held || b.changed?.added) ? <p role="note" className="rounded-xl bg-slate-500/10 px-3 py-2 text-sm text-slate-900 ring-1 ring-inset ring-slate-300">The pieces changed since cycle {next - 1}, so the batch gets a new number when cycle {next} starts. Weigh what goes in at the start.</p> : null}
    </Card>
      {sel && !picking && <Sheet label={`Piece ${sel.cell_no}`} title={`Piece ${sel.cell_no}`} width="max-w-sm" close={close}
        footer={<Button kind="ghost" full onClick={close}>Cancel</Button>}>
        <div>
          <p className="mb-4 text-sm text-slate-700"><PeCode no={sel.piece_no} hint={sel.piece_type === 'block' ? batchHint(b) : undefined} /><span className="block text-slate-600">{[sel.piece_type, hOf(sel) != null && `${hOf(sel)!.toFixed(2)} mm`, sel.start_weight != null && !grown && `${Number(sel.start_weight).toFixed(2)} ct`].filter(Boolean).join(' · ')}</span></p>
          {!step ? <div className="space-y-2">
            <Button kind="danger" full onClick={() => setStep('hold')} disabled={(b.cells ?? []).length < 2}>Hold it</Button>
            <Button kind="secondary" full onClick={() => (grown ? setStep('swap') : setPicking('swap'))}>Swap with another piece</Button>
            {!grown && <p className="text-center text-xs text-slate-600">It never grew, so a swapped piece goes straight back to stock.</p>}
          </div> : <>
            <p className="mb-2 text-sm font-medium">{step === 'swap' ? 'The piece you take out goes to the hold box. It is' : 'The held piece is'}</p>
            <HoldPick value={as} onChange={setAs} />
            <p className="mb-2 mt-4 text-sm font-medium">Why</p>
            <div className="grid grid-cols-2 gap-2">{WHY.map((w) => <button key={w} type="button" aria-pressed={why === w} onClick={() => setWhy(w)} className={`h-12 rounded-xl font-semibold ${why === w ? 'ui-picked' : 'text-slate-800 ring-1 ring-inset ring-slate-300'}`}>{w}</button>)}</div>
            {/* it leaves its group, so it needs a ct of its own (0184) */}
            <Num className="mt-4" label="Its own weight (ct)" ariaLabel={`Piece ${sel.cell_no} own weight (ct)`} unit="ct" value={own} onChange={setOwn} />
            <Button kind={step === 'swap' ? 'primary' : 'danger'} full className="mt-4" disabled={!as || !why || !(Number(own) > 0)} onClick={() => (step === 'swap' ? setPicking('swap') : save(`Hold piece ${sel.cell_no} · ${batchTitle(b, 'batch')}`, 'hold', { cell_id: sel.id, reason: holdText(as!, why), weight: Number(own) }))}>{step === 'swap' ? 'Next: pick the new piece' : 'Hold · sign with PIN'}</Button></>}
        </div>
      </Sheet>}
      {askTrial && <TrialAsk n={1} close={() => setAskTrial(null)} onOk={() => { setAskTrial(null); askTrial(); }} />}
      {picking && <PiecePicker pieces={bx.pieces} used={new Set((b.cells ?? []).map((c) => c.piece_id ?? ''))} inRun={b.cells ?? []} onPick={(t, r) => put(t, r)} onClose={close} cellNo={sel?.cell_no ?? 0} title={picking === 'swap' ? `Swap piece ${sel?.cell_no}: which one goes in?` : 'Add: which piece goes in?'}
        hMin={target != null ? Math.max(0, target - 0.2).toFixed(2) : ''} hMax={target != null ? (target + 0.2).toFixed(2) : ''} seedSize={Number(b.seed_size) || undefined}
        map={<HolderGrid mini D={g.D} size={g.size} label="Where the piece goes" className="mx-auto w-32 shrink-0" cells={g.cells.map((x) => ({ row: x.row, col: x.col, x: x.x, y: x.y, no: x.c?.cell_no ?? null,
          look: (sel ? x.c?.id === sel.id : x.row === spot?.row && x.col === spot?.col) ? 'target' : x.c ? x.c.piece_type : 'empty', aria: 'place' }))} />} />}
      {pinEl}
  </>);
}
