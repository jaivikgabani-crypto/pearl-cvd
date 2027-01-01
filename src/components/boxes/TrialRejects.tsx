'use client';
// Trial-run pieces are REJECT (owner 01-01-2027, 0209). An Admin (own PIN) or the Owner releases one by name, with a reason, after this
// question. Shown on Hold pieces; nothing is drawn when there are none (or before 0209).
import { useState } from 'react';
import { useAdminPin } from '@/components/AdminPin';
import { PeCode } from '@/components/PeCode';
import { usePinGate } from '@/components/SignOff';
import { Button, Card, Field, Sheet } from '@/components/ui';
import { useReload } from '@/lib/answer';
import { isOwner } from '@/lib/desk';
import { act } from '@/lib/floor';
import { uuid } from '@/lib/outbox';
import { peShown } from '@/lib/peNames';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type Row = { id: string; type: 'block' | 'seed' | 'chocolate'; no: string; status: string; height: number | null; weight: number | null };

export default function TrialRejects() {
  const { online, person, boot, can } = useSession(); const { gate, pinEl } = usePinGate(); const { may, askAdmin, adminEl } = useAdminPin();
  const list = useReload<Row[] | null>(online && person && can('admin.manage') ? `trial_reject_list:${person.personId}` : null, () => supabase().rpc('trial_reject_list'));
  const [one, setOne] = useState<Row | null>(null); const [why, setWhy] = useState(''); const [gone, setGone] = useState<string[]>([]);
  const owner = isOwner(person, boot); const rows = (list.data ?? []).filter((r) => !gone.includes(r.id));
  const release = (r: Row) => {
    const reason = why.trim(); const title = `Release ${peShown(r.no).code} from REJECT`; setOne(null);
    const save = async (by: { signed_by?: string }) => { await act('trial.release', { release_id: uuid(), piece_ids: [r.id], reason, ...by }, person!.id); setGone((g) => [...g, r.id]); setTimeout(() => { void list.reload(); }, 2500); };
    if (owner) gate(title, () => save({})); else askAdmin(title, (id) => save({ signed_by: id }));
  };
  if (!rows.length) return pinEl || adminEl ? <>{pinEl}{adminEl}</> : null;
  return (<>
    <section aria-label="Trial-run rejects"><Card className="space-y-2">
      <h2 className="font-semibold">Trial-run pieces · REJECT ({rows.length})</h2>
      <p className="text-sm text-slate-600">They came out of a trial run, so only the Rejection Box takes them.</p>
      <ul className="divide-y divide-slate-100">{rows.map((r) => <li key={r.id} className="flex min-h-12 items-center justify-between gap-2 py-1">
        <span className="min-w-0 break-words text-sm font-semibold"><PeCode no={r.no} />{Number(r.height) > 0 && <span className="font-normal text-slate-600"> · {Number(r.height).toFixed(2)} mm</span>}</span>
        {(owner || may) && <Button kind="secondary" onClick={() => { setWhy(''); setOne(r); }}>Release</Button>}</li>)}</ul>
    </Card></section>
    {one && <Sheet role="alertdialog" label="Release from REJECT" title="Release from REJECT" width="max-w-sm" close={() => setOne(null)}
      footer={<><Button kind="danger" full disabled={!why.trim()} onClick={() => release(one)}>Release as good stock · sign with PIN</Button><Button kind="ghost" full onClick={() => setOne(null)}>Cancel</Button></>}>
      <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900"><PeCode no={one.no} /> came out of a trial run. Released, it may go to the laser, polish and production batches.</p>
      <Field label="Reason" className="mt-3" value={why} onChange={(e) => setWhy(e.target.value)} />
    </Sheet>}
    {pinEl}{adminEl}
  </>);
}
