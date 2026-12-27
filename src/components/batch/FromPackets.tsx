'use client';
// Which packets the pieces of a batch came from, and what stayed in each (0184): kept with the batch, so a mixed holder can be traced piece by piece.
import { useEffect, useState } from 'react';
import { PeCode } from '@/components/PeCode';
import { leftWord, type Source, srcCt } from '@/lib/partialPick';
import { supabase } from '@/lib/supabase';

export default function FromPackets({ id, online }: { id: string; online: boolean }) {
  const [got, setGot] = useState<{ id: string; list: Source[]; nos: Record<string, number[]> } | null>(null);
  useEffect(() => { if (!online || !id) return; let live = true;
    void Promise.all([supabase().from('batches').select('sources').eq('id', id).maybeSingle(), supabase().from('batch_cells').select('cell_no, from_box_id').eq('batch_id', id).is('deleted_at', null)]).then(([b, c]) => {
      const list = (b.data as { sources?: Source[] | null } | null)?.sources; if (!live || !Array.isArray(list)) return; const nos: Record<string, number[]> = {};
      for (const x of (Array.isArray(c.data) ? c.data : []) as { cell_no: number; from_box_id: string | null }[]) if (x.from_box_id) (nos[x.from_box_id] ??= []).push(x.cell_no); setGot({ id, list, nos }); }, () => {});
    return () => { live = false; }; }, [id, online]);
  if (got?.id !== id || !got.list.length) return null;
  return (
    <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5" aria-label="From packets"><h2 className="font-semibold">From packets</h2>
      <ul className="mt-1 divide-y divide-slate-100 text-sm">{got.list.map((s) => <li key={s.box_id} className="py-2"><PeCode no={s.box_no} /> <span className="tabular-nums text-slate-700">· {s.took} pcs taken{s.took_ct != null ? `, ${srcCt(s.took_ct, s.took_about)}` : ''}</span>
        {!!got.nos[s.box_id]?.length && <span className="block text-xs text-slate-600">Pieces {[...got.nos[s.box_id]].sort((a, b) => a - b).join(', ')}</span>}
        <span className="block text-xs text-slate-600">{s.left ? `${s.left} pcs stayed: ${leftWord(s)}` : 'The whole packet'}</span></li>)}</ul></section>);
}
