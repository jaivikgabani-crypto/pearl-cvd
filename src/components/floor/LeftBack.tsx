'use client';
import HoldPick from '@/components/HoldPick';
import Num from '@/components/Num';
import { PeCode } from '@/components/PeCode';
import { type Batch, batchHint, type Cell, lastCycleNo } from '@/lib/floor';
import { holdParts } from '@/lib/hold';
import { joined } from '@/lib/nextCycle';

/** the pieces of the batch that are not on the holder: they are held, each with OK / REJECT, why, and its own ct (0162, 0184) */
export default function LeftBack({ batch, left, hold, own, onHold, onOwn, onBack }: { batch: Batch; left: Cell[]; hold: Record<string, string>; own: Record<string, string>;
  onHold: (id: string, text: string) => void; onOwn: (id: string, ct: string) => void; onBack: (c: Cell) => void }) {
  if (!left.length) return null;
  return (
    <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm" aria-label="Left back">
      <div><h3 className="font-semibold">Left back from C{lastCycleNo(batch)} · {left.length} pc{left.length === 1 ? '' : 's'}</h3>
        <p className="text-xs text-slate-600">{joined(batch) ? 'The pieces are joined in one chocolate, so none can be held. Put them back, or separate the chocolate at the laser first.' : 'Say why each one stays out, and weigh it on its own.'}</p></div>
      <ul className="space-y-3">{left.map((c) => { const id = c.piece_id!; const h = holdParts(hold[id] ?? ''); return (
        <li key={id} className="space-y-2 border-t border-slate-100 pt-3">
          <div className="flex items-center justify-between gap-2"><span className="min-w-0 text-sm"><b>#{c.cell_no}</b> <PeCode no={c.piece_no} hint={batchHint(batch)} serial={false} /></span>
            <button type="button" onClick={() => onBack(c)} aria-label={`Put back piece ${c.cell_no}`} className="press h-11 shrink-0 rounded-xl px-3 text-sm font-semibold text-slate-800 ring-1 ring-inset ring-slate-300">Put back</button></div>
          {!joined(batch) && <><HoldPick value={h.tag} label={`Held piece ${c.cell_no} is`} onChange={(t) => onHold(id, `${t} · ${h.why}`)} />
            <input className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3" placeholder="Reason for holding" aria-label={`Hold reason piece ${c.cell_no}`} value={h.why} onChange={(e) => onHold(id, h.tag ? `${h.tag} · ${e.target.value}` : e.target.value)} />
            <Num label="Its own weight (ct)" ariaLabel={`Held piece ${c.cell_no} own weight (ct)`} unit="ct" value={own[id] ?? ''} onChange={(v) => onOwn(id, v)} /></>}
        </li>); })}</ul>
    </section>);
}
