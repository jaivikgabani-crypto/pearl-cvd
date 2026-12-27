'use client';
// A lot the Lab Office turned back (0159): polish corrects a height, Dia # or the total ct, adds a new photo if needed, and sends it again.
// `reason`: an admin does it for polish (kept in the log).
import { useState } from 'react';
import { peShown } from '@/lib/peNames';
import { PeCode } from '@/components/PeCode';
import Num from '@/components/Num';
import PhotoInput from '@/components/PhotoInput';
import { handLot, useLotTexts } from '@/components/LotTitle';
import { Button } from '@/components/ui';
import { act } from '@/lib/floor';
import type { Handover, PolishItem } from '@/lib/handover';
import type { PhotoRef } from '@/lib/photos';
import { umText, unitMistake } from '@/lib/laserLot';
import { ctWarning, type PolishFix, polishFixes } from '@/lib/polishSend';
import { useSession } from '@/lib/session';

const s = (v: number | string | null | undefined) => (v == null ? '' : String(v));
export default function PolishResend({ h, gate, done, reason }: { h: Handover; gate: (title: string, run: () => Promise<void>) => void; done: () => void; reason?: string }) {
  const [lotName] = useLotTexts([handLot(h)]);
  const { person } = useSession(); const lot = h.polish_send!; const op = person?.role === 'polish';
  const [fix, setFix] = useState<Record<string, PolishFix>>({}); const [total, setTotal] = useState(s(lot.weight)); const [photos, setPhotos] = useState<PhotoRef[]>([]); const [err, setErr] = useState<string | null>(null);
  const val = (x: PolishItem, k: keyof PolishFix) => fix[x.id]?.[k] ?? (k === 'dia' ? s(x.dia_no) : umText(x[k]));
  const set = (x: PolishItem, k: keyof PolishFix, v: string) => { setErr(null); setFix((f) => ({ ...f, [x.id]: { ...f[x.id], [k]: v } })); };
  const name = (x: PolishItem) => (x.cell_no ? `Piece ${x.cell_no}` : peShown(x.no).code); const warn = ctWarning(total, lot.weight_in);
  const go = () => {
    const work = lot.items.filter((x) => !x.held);
    const gap = work.find((x) => !(Number(val(x, 'before')) > 0) || !(Number(val(x, 'after')) > 0)); const up = work.find((x) => Number(val(x, 'after')) > Number(val(x, 'before')));
    const unit = work.find((x) => unitMistake(Number(val(x, 'before')), Number(x.before) * 1000) || unitMistake(Number(val(x, 'after')), Number(val(x, 'before'))));
    const bad = gap ? `${name(gap)}: enter both heights.` : unit ? `${name(unit)}: that height cannot be right. Type µm, like 3240.` : up ? `${name(up)}: height after polish is more than before. Measure again.` : !(Number(total) > 0) ? 'Enter the total ct of all pieces together.' : null;
    setErr(bad); if (bad) return;
    gate(`Send ${lotName} again to ${h.to ?? 'Lab Office Vault'}`, async () => {
      await act('polish.resend', { id: h.id, ref_no: h.ref_no, total_weight: Number(total), photos, fixes: polishFixes(lot.items, fix, op), ...(reason ? { override_reason: reason } : {}) }, person!.id); done(); });
  };
  return (
    <div className="mt-3 space-y-3">
      <ul className="space-y-3" aria-label="Correct the pieces">{lot.items.map((x) => (
        <li key={x.id} className="space-y-1 border-t border-slate-100 pt-2"><b className="text-sm">{x.cell_no ? `#${x.cell_no} · ` : ''}<PeCode no={x.no} /></b>
          {x.held ? <p className="text-sm text-slate-600">On hold · {x.reason}</p> : <div className={`grid gap-2 ${op ? 'grid-cols-[1fr_1fr_4.5rem]' : 'grid-cols-2'}`}>
            <Num label="Before µm" unit="µm" ariaLabel={`${name(x)} height before polish (µm)`} value={val(x, 'before')} onChange={(v) => set(x, 'before', v)} />
            <Num label="After µm" unit="µm" ariaLabel={`${name(x)} height after polish (µm)`} value={val(x, 'after')} onChange={(v) => set(x, 'after', v)} />
            {op && <label className="block text-sm font-medium">Dia #<input aria-label={`${name(x)} Dia number`} value={val(x, 'dia')} onChange={(e) => set(x, 'dia', e.target.value)} className="mt-1 h-12 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-2" /></label>}
          </div>}</li>))}</ul>
      <Num label="Total ct of all pieces together" ariaLabel="Total ct" unit="ct" value={total} onChange={(v) => { setErr(null); setTotal(v); }} />
      {warn && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><b>Check the scale.</b> {warn} You can still send it.</p>}
      <PhotoInput label="New group photo (if anything changed)" kind="polish" value={photos} onChange={setPhotos} />
      {err && <p className="text-sm font-medium text-red-700" role="alert">{err}</p>}
      <Button big full onClick={go}>Send again · PIN</Button>
    </div>);
}
