'use client';
// A lot that was turned back (0157): the laser corrects the ct or a height, adds a new photo if needed, and sends it again, to either place.
import { peShown } from '@/lib/peNames';
import { PeCode } from '@/components/PeCode';
import { useState } from 'react';
import Dest from '@/components/laser/Dest';
import Num from '@/components/Num';
import PhotoInput from '@/components/PhotoInput';
import { handLot, useLotTexts } from '@/components/LotTitle';
import { Button } from '@/components/ui';
import { act } from '@/lib/floor';
import type { Handover, SendItem } from '@/lib/handover';
import { useLaser } from '@/lib/laser';
import type { Dest as To } from '@/lib/laserSend';
import type { Kind } from '@/lib/laserLot';
import type { PhotoRef } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { pickedOr, staffFor, staffName } from '@/lib/staff';

type Fix = { weight?: string; before?: string; height?: string };
const s = (v: number | null | undefined) => (v == null ? '' : String(v));
/** only what was changed is sent */
export function fixesOf(items: SendItem[], fix: Record<string, Fix>) {
  return items.flatMap((x) => { const f = fix[x.id] ?? {}; const d: Record<string, number> = {};
    if (f.weight && Number(f.weight) !== x.weight) d.weight = Number(f.weight); if (f.before && Number(f.before) !== x.before) d.before = Number(f.before); if (f.height && Number(f.height) !== x.after) d.height = Number(f.height);
    return Object.keys(d).length ? [{ output_id: x.id, ...d }] : []; });
}

export default function Resend({ h, gate, done }: { h: Handover; gate: (title: string, run: () => Promise<void>) => void; done: () => void }) {
  const [name] = useLotTexts([handLot(h)]);
  const { boot, person } = useSession(); const { laser } = useLaser(); const items = h.send?.items ?? [];
  const [fix, setFix] = useState<Record<string, Fix>>({}); const [photos, setPhotos] = useState<PhotoRef[]>([]); const [dest, setDest] = useState<To | undefined>();
  const [who, setWho] = useState(''); const [err, setErr] = useState<string | null>(null);
  const approvers = staffFor(boot, ['admin', 'supervisor']).filter((p) => p.id !== person?.personId); const approver = pickedOr(approvers, who); const kind: Kind = items.length && items.every((x) => x.type === 'seed') ? 'seeds' : 'blocks';
  const val = (x: SendItem, k: keyof Fix) => fix[x.id]?.[k] ?? s(k === 'height' ? x.after : x[k]);
  const set = (x: SendItem, k: keyof Fix, v: string) => { setErr(null); setFix((f) => ({ ...f, [x.id]: { ...f[x.id], [k]: v } })); };
  const no = items.some((x) => x.type === 'chocolate' && !x.rest) ? 'A whole chocolate cannot be polished: separate it first.' : null;
  const go = () => {
    const up = items.find((x) => Number(val(x, 'before')) > 0 && Number(val(x, 'height')) > Number(val(x, 'before')));
    const bad = up ? `${peShown(up.no).code}: height after is more than before.` : !dest ? 'Choose where it goes: Polish or Lab Office Vault.' : dest === 'polish' && !approver ? 'Choose who approves it for polish.' : null;
    setErr(bad); if (bad) return;
    const where = dest === 'polish' ? `Polish, ${staffName(boot, approver) ?? 'approval'} approves` : 'Lab Office Vault';
    gate(`Send ${name} again to ${where}`, async () => {
      await act('laser.resend', { id: h.id, ref_no: h.ref_no, dest, ...(dest === 'polish' ? { approver } : {}), to_name: where, photos, fixes: fixesOf(items, fix) }, person!.id); done(); });
  };
  return (
    <div className="mt-3 space-y-3">
      <ul className="space-y-3" aria-label="Correct the pieces">{items.map((x) => (
        <li key={x.id} className="space-y-1 border-t border-slate-100 pt-2"><b className="text-sm">{x.rest ? 'All pieces weighed together' : <>{x.cell_no ? `#${x.cell_no} · ` : ''}<PeCode no={x.no} /></>}</b>
          <div className="grid grid-cols-3 gap-2">
            {(x.rest || x.weight != null) && <Num label="Ct" ariaLabel={`${x.no} ct`} value={val(x, 'weight')} onChange={(v) => set(x, 'weight', v)} />}
            {!x.rest && <><Num label="H before" ariaLabel={`${x.no} height before (mm)`} value={val(x, 'before')} onChange={(v) => set(x, 'before', v)} /><Num label="H after" ariaLabel={`${x.no} height after (mm)`} value={val(x, 'height')} onChange={(v) => set(x, 'height', v)} /></>}
          </div></li>))}</ul>
      <PhotoInput label="New group photo (if anything changed)" kind="laser" value={photos} onChange={setPhotos} />
      <Dest kinds={[kind]} go={{ [kind]: dest }} setGo={(_, d) => { setErr(null); setDest(d); }} no={{ [kind]: no }} admin={laser?.vault_admins?.[0]?.name ?? null} approvers={approvers} approver={approver} setApprover={(id) => { setErr(null); setWho(id); }} />
      {err && <p className="text-sm font-medium text-red-700" role="alert">{err}</p>}
      <Button big full onClick={go}>Send again · PIN</Button>
    </div>);
}
