'use client';
// The held pieces an issue leaves out, and the Admin's override (0216): a reason, and the piece comes off hold so it can be picked. The reason is written
// in the piece's history. A REJECT piece is not offered: change it to OK in Hold first.
import Link from 'next/link';
import { useCallback, useState } from 'react';
import { PeCode } from '@/components/PeCode';
import { usePinGate } from '@/components/SignOff';
import { Button } from '@/components/ui/Button';
import Sheet from '@/components/ui/Sheet';
import { useReload } from '@/lib/answer';
import { act, refreshFloor } from '@/lib/floor';
import { isPlainAdmin } from '@/lib/sop';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type Held = { cell_id: string; batch_id: string; batch_no: string | null; piece_id: string; piece_no: string; reason: string | null; decision?: string | null; batch_waiting: boolean };

export default function HeldLeftOut({ batches, pieces, released }: { /** batches and pieces this issue is about */ batches: string[]; pieces: string[]; released: () => void }) {
  const { online, person, boot, can } = useSession(); const { gate, pinEl } = usePinGate();
  const may = !!person && isPlainAdmin(person, boot) && can('admin.manage') && can('hold.manage') && (batches.length > 0 || pieces.length > 0);
  const [rev, setRev] = useState(0);
  const held = useReload<Held[]>(online && may ? `held-out:${rev}:${person!.personId}` : null, () => supabase().rpc('hold_box')).data;
  const [open, setOpen] = useState<Held | null>(null); const [why, setWhy] = useState(''); const [err, setErr] = useState<string | null>(null);
  const close = useCallback(() => { setOpen(null); setWhy(''); setErr(null); }, []);
  const mine = (held ?? []).filter((h) => batches.includes(h.batch_id) || pieces.includes(h.piece_id));
  if (!may || (!mine.length && !open)) return null;
  const release = (h: Held, to: 'batch' | 'stock') => gate('Override hold', async () => {
    try { await act('hold.release', { cell_id: h.cell_id, to, override_reason: why.trim() }, person!.id); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); return; }
    close(); setRev((x) => x + 1); void refreshFloor(true); released();
  });
  return (
    <div className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900" data-held-out>
      <p className="font-semibold">Hold: {mine.length} piece{mine.length === 1 ? '' : 's'} left out</p>
      <ul>{mine.map((h) => <li key={h.cell_id} className="flex items-center justify-between gap-2"><span className="min-w-0"><PeCode no={h.piece_no} />{h.reason ? <span className="block break-words text-xs">{h.reason}</span> : null}</span>
        {h.decision === 'REJECT' ? <Link href="/hold" className="flex min-h-11 shrink-0 items-center font-semibold underline">Reject: see Hold</Link>
          : <Button kind="secondary" onClick={() => setOpen(h)} className="shrink-0 text-sm">Override</Button>}</li>)}</ul>
      {open && <Sheet label="Override hold" title="Override hold" width="max-w-sm" close={close} footer={<Button kind="ghost" full onClick={close}>Cancel</Button>}>
        <div className="space-y-3 text-slate-900">
          <p><PeCode no={open.piece_no} /></p>
          <input className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3" aria-label="Why the hold is overridden" placeholder="Why it goes although held" value={why} onChange={(e) => setWhy(e.target.value)} />
          {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
          {open.batch_waiting && <Button full disabled={!why.trim()} onClick={() => release(open, 'batch')}>Put back in its batch</Button>}
          <Button full kind={open.batch_waiting ? 'secondary' : 'primary'} disabled={!why.trim()} onClick={() => release(open, 'stock')}>Take out of hold to free stock</Button>
          <p className="text-xs text-slate-600">Then add it to the list below.</p>
        </div>
      </Sheet>}
      {pinEl}
    </div>
  );
}
