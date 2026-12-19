'use client';
import { useState } from 'react';
import { usePinGate } from '@/components/SignOff';
import PhotoInput from '@/components/PhotoInput';
import type { PhotoRef } from '@/lib/photos';
import { act, type Batch, batchTitle, type Floor } from '@/lib/floor';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';

const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';

/** batches that can go back in as they are: a cycle done, not final, back in the lab (not at laser / polish) */
export const canContinue = (b: Batch) => b.cycles_done > 0 && !!b.last_cycle && !b.last_cycle.is_final && !b.final && (b.route?.at ?? 'lab') === 'lab';

/** Same-batch continuation (owner 19-12-2026, PR #3): the same pieces go back in after a cycle, a few may be held.
 *  Only the total weight (ct), the height of each piece (mm) and the plotting photo (compulsory) are asked. */
export default function ContinueBatch({ floor, done }: { floor: Floor; done: () => void }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate();
  const list = (floor.batches ?? []).filter(canContinue);
  const [bid, setBid] = useState(''); const b = list.find((x) => x.id === bid) ?? null;
  const [id] = useState(() => uuid());   // one id: Save again after a dropped connection is the same continuation
  const [weight, setWeight] = useState(''); const [hs, setHs] = useState<Record<string, string>>({});
  const [hold, setHold] = useState<Record<number, string>>({}); const [photos, setPhotos] = useState<PhotoRef[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const pick = (x: string) => {
    const nb = list.find((y) => y.id === x) ?? null; setBid(x); setHold({}); setErr(null);
    setWeight(nb?.weight_now != null ? String(nb.weight_now) : '');
    const prev = nb?.now_heights ?? nb?.last_cycle?.final_heights ?? {};
    setHs(Object.fromEntries((nb?.cells ?? []).map((c) => [String(c.cell_no), prev[String(c.cell_no)] != null ? String(prev[String(c.cell_no)]) : ''])));
  };
  const cells = b?.cells ?? []; const active = cells.filter((c) => hold[c.cell_no] == null);
  const save = () => {
    setErr(null);
    if (!b) return setErr('Pick the batch.');
    if (!(Number(weight) > 0)) return setErr('Enter the total weight (ct) of the pieces going in.');
    if (!active.length) return setErr('Every piece is held: nothing goes back in.');
    const miss = active.filter((c) => !(Number(hs[String(c.cell_no)]) > 0));
    if (miss.length) return setErr(`Enter the height of piece ${miss.map((c) => c.cell_no).join(', ')}.`);
    if (!photos.length) return setErr('Take the plotting photo.');
    gate(`Continue ${batchTitle(b)}`, async () => {
      await act('batch.continue', { id, batch_id: b.id, total_weight: Number(weight),
        heights: Object.fromEntries(active.map((c) => [String(c.cell_no), Number(hs[String(c.cell_no)])])),
        hold: Object.entries(hold).map(([n, r]) => ({ cell_no: Number(n), reason: r.trim() || null })), photos }, person!.id);
      done();
    });
  };
  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <label className="block text-sm font-medium">Batch (after its last cycle)
          <select className={input} value={bid} onChange={(e) => pick(e.target.value)}>
            <option value="">Pick the batch…</option>
            {list.map((x) => <option key={x.id} value={x.id}>{batchTitle(x)} · after cycle {x.last_cycle?.cycle_no} · {x.cells.length} pcs</option>)}
          </select></label>
        {!list.length && <p className="text-sm text-slate-500">No batch is back in the lab after a cycle.</p>}
        {b && <>
          <label className="block text-sm font-medium">Total weight (ct)
            <input className={input} inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} aria-label="Total weight (ct)" /></label>
          <div>
            <p className="text-sm font-medium">Height per piece (mm) · {active.length} of {cells.length} go in</p>
            <ul className="mt-2 space-y-2">
              {cells.map((c) => { const held = hold[c.cell_no] != null; return (
                <li key={c.cell_no} className="flex items-center gap-2">
                  <span className="w-20 shrink-0 text-sm"><b>#{c.cell_no}</b> <span className="text-slate-500">{c.piece_no}</span></span>
                  {held ? <input className={input} placeholder="Reason for holding" value={hold[c.cell_no]} aria-label={`Hold reason piece ${c.cell_no}`}
                      onChange={(e) => setHold({ ...hold, [c.cell_no]: e.target.value })} />
                    : <input className={input} inputMode="decimal" value={hs[String(c.cell_no)] ?? ''} aria-label={`Height piece ${c.cell_no} (mm)`}
                      onChange={(e) => setHs({ ...hs, [String(c.cell_no)]: e.target.value })} />}
                  <button type="button" className="h-12 shrink-0 rounded-xl px-3 text-sm font-semibold text-slate-700 ring-1 ring-slate-300"
                    onClick={() => { const n = { ...hold }; if (held) delete n[c.cell_no]; else n[c.cell_no] = ''; setHold(n); }}>{held ? 'Put back' : 'Hold'}</button>
                </li>); })}
            </ul>
          </div>
          <PhotoInput label="Plotting photo" kind="plotting" value={photos} onChange={setPhotos} required />
        </>}
        {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
        <button type="button" onClick={save} disabled={!b} className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white disabled:opacity-50">
          Save continuation · PIN</button>
      </section>
      {pinEl}
    </div>);
}
