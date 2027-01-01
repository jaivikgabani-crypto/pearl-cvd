'use client';
// OK / REJECT from a lot just received or waiting for its box (owner 31-12-2026): only the pieces to keep aside are marked, the rest stay free to issue.
// A mark is the batch's own Hold (batch.pieces, 0166): the same rules, events and hand-over as a hold made on the batch page.
import { useEffect, useState } from 'react';
import { PeCode } from '@/components/PeCode';
import { usePinGate } from '@/components/SignOff';
import { Button, Field } from '@/components/ui';
import Sheet from '@/components/ui/Sheet';
import { act } from '@/lib/floor';
import { type HoldTag, holdText } from '@/lib/hold';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export interface GradePiece { id: string; no: string }
type Cell = { id: string; batch_id: string; block_id: string | null; seed_id: string | null };
type Row = GradePiece & { cell: Cell; layout: number };

export default function GradeLot({ pieces, close, saved }: { pieces: GradePiece[]; close: () => void; saved?: () => void }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate({ allowOther: true });
  const [rows, setRows] = useState<Row[] | null>(null); const [err, setErr] = useState(''); const [tags, setTags] = useState<Record<string, HoldTag>>({}); const [why, setWhy] = useState('');
  const key = pieces.map((p) => p.id).sort().join(',');
  useEffect(() => {
    let live = true; const ids = key.split(',').filter(Boolean);
    void (async () => {
      const list = ids.join(',');
      const { data, error } = await supabase().from('batch_cells').select('id, batch_id, block_id, seed_id').or(`block_id.in.(${list}),seed_id.in.(${list})`).is('held_at_cycle', null).is('deleted_at', null);
      const cells = (data ?? []) as Cell[];
      const b = cells.length ? await supabase().from('batches').select('id, layout_version').in('id', [...new Set(cells.map((c) => c.batch_id))]) : { data: [], error: null };
      if (!live) return; if (error || b.error) return setErr('Could not read the pieces. Check the internet and open this again.');
      const layout = new Map((b.data as { id: string; layout_version: number | null }[]).map((x) => [x.id, x.layout_version ?? 0]));
      setRows(pieces.flatMap((p) => { const cell = cells.find((c) => c.block_id === p.id || c.seed_id === p.id); return cell ? [{ ...p, cell, layout: layout.get(cell.batch_id) ?? 0 }] : []; }));
    })();
    return () => { live = false; };
  }, [key]);   // eslint-disable-line react-hooks/exhaustive-deps -- the ids say which pieces
  const marked = (rows ?? []).filter((r) => tags[r.id]);
  const save = () => person && gate(`${marked.length} piece${marked.length === 1 ? '' : 's'} OK / REJECT`, async () => {
    for (const r of marked) await act('batch.pieces', { op: 'hold', batch_id: r.cell.batch_id, cell_id: r.cell.id, layout_version: r.layout, reason: holdText(tags[r.id], why) }, person.id, new Date(), undefined, { attempt: `batch.pieces|hold|${r.cell.id}` });
    saved?.(); close();
  });
  const flip = (id: string, t: HoldTag) => setTags((x) => { const n = { ...x }; if (n[id] === t) delete n[id]; else n[id] = t; return n; });
  return (
    <Sheet label="Mark OK / REJECT" title="Mark OK / REJECT" close={close}
      footer={<Button full disabled={!marked.length} onClick={save}>{marked.length ? `Mark ${marked.length} · PIN` : 'Tap OK or REJECT'}</Button>}>
      <p className="mb-3 text-sm text-slate-700">Mark only the pieces to keep aside. A marked piece is held: it does not go to polish until it is released. The rest stay ready.</p>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      {!rows && !err && <p className="text-sm text-slate-600">Loading…</p>}
      {rows && !rows.length && <p className="text-sm text-slate-700">None of these pieces can be marked: they are held already, or belong to no batch.</p>}
      <ul className="divide-y divide-slate-200">{(rows ?? []).map((r) => <li key={r.id} data-grade={r.no} className="flex items-center gap-2 py-1.5">
        <span className="min-w-0 flex-1 text-sm"><PeCode no={r.no} /></span>
        {(['OK', 'REJECT'] as const).map((t) => <button key={t} type="button" aria-pressed={tags[r.id] === t} aria-label={`${t} ${r.no}`} onClick={() => flip(r.id, t)}
          className={`press h-11 shrink-0 rounded-xl px-3 text-sm font-semibold ring-1 ring-inset ${tags[r.id] === t ? (t === 'OK' ? 'bg-emerald-500/20 text-emerald-800 ring-emerald-600' : 'bg-red-500/15 text-red-700 ring-red-600') : 'text-slate-800 ring-slate-300'}`}>{t}</button>)}</li>)}</ul>
      {marked.length > 0 && <div className="mt-3"><Field label="Why (optional)" value={why} onChange={(e) => setWhy(e.target.value)} /></div>}
      {pinEl}
    </Sheet>);
}
