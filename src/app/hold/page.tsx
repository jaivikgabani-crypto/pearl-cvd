'use client';
// Hold pieces box (owner 03/05-12-2026): pieces taken out of a batch (defect, or height not suited) at cycle start, at the laser or at polish.
// A wrong height is not a defect: such a piece usually goes back to stock and can be used in another batch. From here a piece goes
// back to stock (with its latest height), is scrapped (reason), or goes back into its own batch while that batch waits between cycles.
import { peShown } from '@/lib/peNames';
import { PeCode } from '@/components/PeCode';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { usePinGate } from '@/components/SignOff';
import { Button, Card, Empty, Page, Pill } from '@/components/ui';
import { kvSaveSoon, memGet, memLoad, memSet } from '@/lib/db';
import Num from '@/components/Num';
import PhotoInput from '@/components/PhotoInput';
import RowsPanel from '@/components/floor/RowsPanel';
import { act, type Batch, useFloor } from '@/lib/floor';
import { packRows, rowsOf, rowsPayload, rowsProblem } from '@/lib/layout';
import type { PhotoRef } from '@/lib/photos';
import { type HoldTag, holdParts } from '@/lib/hold';
import HoldPick from '@/components/HoldPick';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type Held = { cell_id: string; batch_id: string; batch_no: string | null; cell_no: number; piece_type: 'seed' | 'block'; piece_id: string; piece_no: string; code: string | null;
  reason: string | null; /** OK / REJECT, null = not decided yet (0164) */ decision?: HoldTag | null; held_at_cycle: number; held_at: string | null; height: number | null; weight: number | null; length: number | null; width: number | null; batch_waiting: boolean };
const f2 = (v: number | null) => (v == null ? '—' : Number(v).toFixed(2));
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : '');

export default function HoldPage() {
  const { online, person, can } = useSession(); const { gate, pinEl } = usePinGate();
  const [list, setList] = useState<Held[] | null>(() => memGet<Held[]>('hold_box') ?? null); const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<{ id: string; to: 'stock' | 'scrap' } | null>(null); const [val, setVal] = useState('');
  const load = useCallback(async () => {
    const { data, error } = await supabase().rpc('hold_box');
    // refused (e.g. the person signed in without internet) or failed: keep showing the last copy (replay Doc66 09-12-2026)
    if (error) setErr(/NOT_ALLOWED/.test(error.message) ? (person?.offline ? 'Could not refresh the hold box: switch person once with internet to see the latest. Showing the last saved list.' : 'Only an Admin opens the hold box. Ask an Admin to decide on a held piece.') : `Could not refresh the hold box (${error.message.replace(/_/g, ' ')}). Showing the last saved list.`);
    else { setErr(null); setList((data ?? []) as Held[]); memSet('hold_box', data ?? []); kvSaveSoon({ hold_box: data ?? [] }); }
  }, []);
  useEffect(() => { void memLoad<Held[]>('hold_box').then((c) => { if (c) setList((l) => l ?? c); }); }, []);   // the last copy at once, also offline
  const sees = can('admin.manage'); useEffect(() => { if (online && sees) void load(); }, [online, sees, person?.id, load]);
  // back into its batch (0162): its old place may be used by another piece, or gone since the others were re-packed: then the rows are set again
  const { floor } = useFloor(); const [pack, setPack] = useState<{ h: Held; b: Batch } | null>(null); const [rows, setRows] = useState<number[] | null>(null); const [photos, setPhotos] = useState<PhotoRef[]>([]); const [dia, setDia] = useState('');
  const toBatch = async (h: Held) => {
    setErr(null); const b = floor?.batches?.find((x) => x.id === h.batch_id) ?? floor?.machines.find((m) => m.batch?.id === h.batch_id)?.batch ?? null;
    if (b) { const { data, error } = await supabase().from('batch_cells').select('row, col, x_mm').eq('id', h.cell_id).maybeSingle();
      if (error || !data) return setErr('The place of this piece could not be read. Check the connection and tap again.');
      if ((b.layout?.rows?.length && data.x_mm == null) || b.cells.some((c) => c.row === data.row && c.col === data.col)) { setRows(null); setPhotos([]); setDia(''); setPack({ h, b }); return; } }
    send(h, 'batch');
  };
  const may = !!person && can('hold.manage');
  const send = (h: Held, to: 'stock' | 'scrap' | 'batch', extra: Record<string, unknown> = {}) =>
    gate(`${to === 'stock' ? 'Back to stock' : to === 'scrap' ? 'Scrap' : 'Back into batch'}: ${peShown(h.piece_no).code}`, async () => {
      await act('hold.release', { cell_id: h.cell_id, to, ...extra }, person!.id);
      setList((l) => (l ?? []).filter((x) => x.cell_id !== h.cell_id)); setOpen(null); setVal(''); setPack(null);
      setTimeout(() => { void load(); }, 2500);
    });

  // OK or REJECT (owner 24-12-2026): chosen when a piece is held; here it is set for pieces held before that, or corrected
  const decide = (hs: Held[], d: HoldTag) => { const todo = hs.filter((h) => h.decision !== d); if (!todo.length) return;
    gate(`${d}: ${todo.length === 1 ? peShown(todo[0].piece_no).code : `${todo.length} pieces of ${peShown(todo[0].batch_no ?? 'batch', { kind: 'batch' }).code}`}`, async () => {
      const ids = todo.map((h) => h.cell_id); await act('hold.decide', { cell_ids: ids, decision: d }, person!.id);
      setList((l) => (l ?? []).map((x) => (ids.includes(x.cell_id) ? { ...x, decision: d, reason: [d, holdParts(x.reason).why].filter(Boolean).join(' · ') } : x)));
      setTimeout(() => { void load(); }, 2500);
    }); };
  const undecided = (list ?? []).filter((h) => !h.decision); const groups = [...new Set(undecided.map((h) => h.batch_id))].map((id) => undecided.filter((h) => h.batch_id === id)).filter((g) => g.length > 1);
  if (!can('admin.manage')) return <Page back title="Hold pieces"><Empty>Only the admin and the owner see the hold box.</Empty></Page>;
  if (!online && !list) return <Page back title="Hold pieces"><Empty>The hold box needs internet.</Empty></Page>;
  return (
    <Page back title="Hold pieces" sub={list ? `${list.length} piece${list.length === 1 ? '' : 's'} on hold` : 'Loading…'}>
      <p className="text-sm text-slate-600">Pieces taken out of a batch: defect, or height not suited. A wrong height is not a defect: such a piece can go back to stock and into another batch. Every held piece is either OK or REJECT.</p>
      {err && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800" role="alert">{err}</p>}
      {list && !list.length && <Empty>No piece on hold.</Empty>}
      {may && groups.length > 0 && <section className="space-y-3" aria-label="Not decided yet">
        <h2 className="font-semibold">Not decided yet: OK or REJECT?</h2>
        {groups.map((g) => <Card key={g[0].batch_id} className="space-y-2">
          <p className="text-sm"><b><PeCode no={g[0].batch_no ?? 'batch'} hint={{ kind: 'batch' }} /></b> · all {g.length} pieces are</p>
          <HoldPick value={null} label={`All ${g.length} pieces are`} onChange={(d) => decide(g, d)} /></Card>)}
      </section>}
      <div className="space-y-3">{(list ?? []).map((h) => (
        <Card key={h.cell_id} className="space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <Link href={`/piece?q=${encodeURIComponent(h.piece_no)}`} className="text-lg underline decoration-sky-800"><PeCode no={h.piece_no} /></Link>
            </div>
            <Pill tone={h.decision === 'REJECT' ? 'red' : h.decision === 'OK' ? 'green' : 'amber'}>{h.decision ?? 'Not decided'}</Pill>
          </div>
          <p className="text-sm">
            <b className="tabular-nums">{f2(h.height)}</b> mm{h.weight != null ? ` · ${f2(h.weight)} ct` : ''}{h.length && h.width ? ` · ${f2(h.length)} × ${f2(h.width)}` : ''}
            <span className="block text-slate-500">from <Link href={`/batch?id=${h.batch_id}`} className="underline"><PeCode no={h.batch_no ?? 'batch'} hint={{ kind: 'batch' }} /></Link> · cell {h.cell_no} · held {h.held_at_cycle > 1 ? `before cycle ${h.held_at_cycle}` : ''} {when(h.held_at)}</span>
          </p>
          {holdParts(h.reason).why && <p className="break-words text-sm text-slate-600">Why: {holdParts(h.reason).why}</p>}
          {may && <HoldPick value={h.decision ?? null} label="This piece is" onChange={(d) => decide([h], d)} />}
          {may && (open?.id === h.cell_id ? (
            <div className="flex gap-2" data-kb-context={`Hold · ${h.code ?? h.piece_no}`}>
              <input autoFocus value={val} onChange={(e) => setVal(e.target.value)}
                aria-label="Scrap reason" placeholder="Why scrap?"
                className="h-12 min-w-0 flex-1 rounded-xl border border-slate-300 px-3" />
              <Button kind={open.to === 'scrap' ? 'danger' : 'primary'} disabled={open.to === 'scrap' && !val.trim()}
                onClick={() => send(h, open.to, { reason: val.trim() })}>Scrap</Button>
              <Button kind="ghost" onClick={() => { setOpen(null); setVal(''); }}>✕</Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {/* goes back with its latest recorded height (owner 16-12-2026: no typed height) */}
              <Button onClick={() => send(h, 'stock')}>Back to stock · {f2(h.height)} mm</Button>
              {h.batch_waiting && <Button kind="secondary" onClick={() => void toBatch(h)}>Back into {h.batch_no ? <PeCode no={h.batch_no} hint={{ kind: 'batch' }} serial={false} /> : 'batch'}</Button>}
              <Button kind="ghost" onClick={() => { setOpen({ id: h.cell_id, to: 'scrap' }); setVal(''); }}>Scrap</Button>
            </div>))}
          {pack?.h.cell_id === h.cell_id && (() => { const { b } = pack; const list = [...b.cells, { id: h.cell_id, cell_no: h.cell_no, piece_type: h.piece_type, row: 0, col: 0, start_height: h.height }].sort((x, y) => x.cell_no - y.cell_no);
            const size = Number(b.layout?.size) || Number(b.seed_size) || 0, D = Number(b.holder_size) || Math.round(Number(dia)) || 0; const was = b.cells.length ? rowsOf(b.cells) : []; const packed = rows && !rowsProblem(rows, list.length, size, D) ? packRows(list, rows, size) : null;
            return <div className="space-y-3 rounded-2xl bg-slate-500/5 p-2" aria-label="New rows">
              <PhotoInput label="Plotting photo with the piece back (optional)" kind="plotting" value={photos} onChange={setPhotos} />
              {!b.holder_size && <Num label="Holder Ø" unit="mm" value={dia} onChange={setDia} />}
              <RowsPanel cells={list.map((c) => ({ id: c.id, cell_no: c.cell_no, piece_type: c.piece_type, height: b.now_heights?.[String(c.cell_no)] ?? c.start_height }))} size={size} D={D} photos={photos} rows={rows} onRows={setRows}
                start={[...was.slice(0, -1), (was[was.length - 1] ?? 0) + 1]} why={`The place of piece ${h.cell_no} is not free any more. Set the rows with it back in: it goes in under its own number.`} />
              <div className="flex gap-2"><Button kind="ghost" onClick={() => setPack(null)}>Cancel</Button>
                <Button full disabled={!packed} onClick={() => { if (packed) send(h, 'batch', { ...rowsPayload(packed, rows!, size), ...(b.holder_size ? {} : { holder_size: D }) }); }}>Put back with these rows</Button></div></div>; })()}
        </Card>))}</div>
      {pinEl}
    </Page>);
}
