'use client';
// Hold pieces box (owner 03/05-12-2026): pieces taken out of a batch (defect, or height not suited) at cycle start, at the laser or at polish.
// Every held piece is OK or REJECT, and that says its box (owner 28-12-2026): OK → OK Box, REJECT → Rejection Box; changing the
// decision moves a boxed piece along. It can also go back into its own batch while that batch waits between cycles. Under "More":
// scrap (reason), and for an OK piece release to free stock (with its latest height).
import { peShown } from '@/lib/peNames';
import { PeCode } from '@/components/PeCode';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { usePinGate } from '@/components/SignOff';
import { Button, Card, Empty, Page, Pill, Sheet } from '@/components/ui';
import { useAdminPin } from '@/components/AdminPin';
import { useReload } from '@/lib/answer';
import { boxTitle } from '@/lib/boxRole';
import type { Box } from '@/lib/boxView';
import { boxFor, boxSays, boxTone, HOLD_ROLE, toMove, vaultBoxOf } from '@/lib/holdBox';
import { placeLots } from '@/lib/placeBox';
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
  const [more, setMore] = useState<Held | null>(null); const [scrap, setScrap] = useState(false); const [val, setVal] = useState('');
  const { askAdmin, adminEl } = useAdminPin();
  const board = useReload<Box[]>(online && can('admin.manage') ? 'box_board' : null, () => supabase().rpc('box_board')); const boxes = board.data;
  const closeMore = () => { setMore(null); setScrap(false); setVal(''); };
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
      setList((l) => (l ?? []).filter((x) => x.cell_id !== h.cell_id)); closeMore(); setPack(null);
      setTimeout(() => { void load(); }, 2500);
    });

  // the Admin's PIN puts pieces in a box (box.place): the move is written in the box ledger by the server
  const place = async (hs: Held[], box: Box, admin: string) => { await placeLots(hs.map((h) => ({ type: h.piece_type, id: h.piece_id })), { id: box.id, name: boxTitle(box) }, admin, person!.id); await board.reload(); };
  const putIn = (h: Held, box: Box) => askAdmin(`Put ${peShown(h.piece_no).code} in ${boxTitle(box)}`, (admin) => place([h], box, admin));
  // OK or REJECT (owner 24-12-2026): chosen when a piece is held; here it is set for pieces held before that, or corrected.
  // A piece already in the other decision's box moves with it, on the same Admin PIN
  const decide = (hs: Held[], d: HoldTag) => { const todo = hs.filter((h) => h.decision !== d); if (!todo.length) return;
    const moving = toMove(boxes ?? [], todo, d); const target = boxFor(boxes ?? [], d);
    const save = async () => {
      const ids = todo.map((h) => h.cell_id); await act('hold.decide', { cell_ids: ids, decision: d }, person!.id);
      setList((l) => (l ?? []).map((x) => (ids.includes(x.cell_id) ? { ...x, decision: d, reason: [d, holdParts(x.reason).why].filter(Boolean).join(' · ') } : x)));
      setTimeout(() => { void load(); }, 2500);
    };
    const what = `${d}: ${todo.length === 1 ? peShown(todo[0].piece_no).code : `${todo.length} pieces of ${peShown(todo[0].batch_no ?? 'batch', { kind: 'batch' }).code}`}`;
    if (moving.length && target) askAdmin(`${what}, move to ${boxTitle(target)}`, async (admin) => { await save(); await place(moving, target, admin); });
    else gate(what, save); };
  const undecided = (list ?? []).filter((h) => !h.decision); const groups = [...new Set(undecided.map((h) => h.batch_id))].map((id) => undecided.filter((h) => h.batch_id === id)).filter((g) => g.length > 1);
  if (!can('admin.manage')) return <Page back title="Hold pieces"><Empty>Only the admin and the owner see the hold box.</Empty></Page>;
  if (!online && !list) return <Page back title="Hold pieces"><Empty>The hold box needs internet.</Empty></Page>;
  return (
    <Page back title="Hold pieces" sub={list ? `${list.length} piece${list.length === 1 ? '' : 's'} on hold` : 'Loading…'}>
      <p className="text-sm text-slate-600">Pieces taken out of a batch: defect, or height not suited. Every held piece is either OK or REJECT: OK goes in the OK Box, REJECT in the Rejection Box.</p>
      <Link href="/hold/custody" className="flex min-h-11 items-center text-sm font-semibold underline">Handovers from the floor: verify ›</Link>
      {err && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800" role="alert">{err}</p>}
      {list && !list.length && <Empty>No piece on hold.</Empty>}
      {may && groups.length > 0 && <section className="space-y-3" aria-label="Not decided yet">
        <h2 className="font-semibold">Not decided yet: OK or REJECT?</h2>
        {groups.map((g) => <Card key={g[0].batch_id} className="space-y-2">
          <p className="text-sm"><b><PeCode no={g[0].batch_no ?? 'batch'} hint={{ kind: 'batch' }} /></b> · all {g.length} pieces are</p>
          <HoldPick value={null} label={`All ${g.length} pieces are`} onChange={(d) => decide(g, d)} /></Card>)}
      </section>}
      <div className="space-y-3">{(list ?? []).map((h) => { const at = boxes ? vaultBoxOf(boxes, h.piece_id) : null; const target = boxes && h.decision ? boxFor(boxes, h.decision) : null; return (
        <Card key={h.cell_id} className="space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <Link href={`/piece?q=${encodeURIComponent(h.piece_no)}`} className="text-lg underline decoration-sky-800"><PeCode no={h.piece_no} /></Link>
            </div>
            <span className="flex shrink-0 flex-col items-end gap-1" data-box-pill>
              {boxes && <Pill tone={boxTone(at)}>{boxSays(at)}</Pill>}
              {!may && <Pill tone={h.decision === 'REJECT' ? 'red' : h.decision === 'OK' ? 'green' : 'amber'}>{h.decision ?? 'Not decided'}</Pill>}
            </span>
          </div>
          <p className="text-sm">
            <b className="tabular-nums">{f2(h.height)}</b> mm{h.weight != null ? ` · ${f2(h.weight)} ct` : ''}{h.length && h.width ? ` · ${f2(h.length)} × ${f2(h.width)}` : ''}
            <span className="block text-slate-500">from <Link href={`/batch?id=${h.batch_id}`} className="underline"><PeCode no={h.batch_no ?? 'batch'} hint={{ kind: 'batch' }} /></Link> · cell {h.cell_no} · held {h.held_at_cycle > 1 ? `before cycle ${h.held_at_cycle}` : ''} {when(h.held_at)}</span>
          </p>
          {holdParts(h.reason).why && <p className="break-words text-sm text-slate-600">Why: {holdParts(h.reason).why}</p>}
          {may && <>
            <HoldPick value={h.decision ?? null} label="This piece is" onChange={(d) => decide([h], d)} />
            {!h.decision ? <p className="text-sm text-slate-600">Choose OK or REJECT first, then put it in its box.</p>
              : boxes && at?.role !== HOLD_ROLE[h.decision] && (target ? <Button full onClick={() => putIn(h, target)}>Put in {boxTitle(target)}</Button>
                : <p className="text-sm text-slate-600">No {h.decision === 'OK' ? 'OK' : 'Rejection'} Box is set up.</p>)}
            <div className="flex gap-2">
              {h.batch_waiting && <Button kind="secondary" onClick={() => void toBatch(h)} className="h-auto! min-h-12 min-w-0 flex-1 px-3! py-1.5 text-sm"><span className="min-w-0 break-words">Return to {h.batch_no ? <PeCode no={h.batch_no} hint={{ kind: 'batch' }} serial={false} /> : 'batch'} · cell {h.cell_no}</span></Button>}
              <Button kind="secondary" onClick={() => setMore(h)} ariaLabel={`More for ${peShown(h.piece_no).code}`} className={h.batch_waiting ? 'shrink-0' : 'flex-1'}>More ⋯</Button>
            </div>
          </>}
          {pack?.h.cell_id === h.cell_id && (() => { const { b } = pack; const list = [...b.cells, { id: h.cell_id, cell_no: h.cell_no, piece_type: h.piece_type, row: 0, col: 0, start_height: h.height }].sort((x, y) => x.cell_no - y.cell_no);
            const size = Number(b.layout?.size) || Number(b.seed_size) || 0, D = Number(b.holder_size) || Math.round(Number(dia)) || 0; const was = b.cells.length ? rowsOf(b.cells) : []; const packed = rows && !rowsProblem(rows, list.length, size, D) ? packRows(list, rows, size) : null;
            return <div className="space-y-3 rounded-2xl bg-slate-500/5 p-2" aria-label="New rows">
              <PhotoInput label="Plotting photo with the piece back (optional)" kind="plotting" value={photos} onChange={setPhotos} />
              {!b.holder_size && <Num label="Holder Ø" unit="mm" value={dia} onChange={setDia} />}
              <RowsPanel cells={list.map((c) => ({ id: c.id, cell_no: c.cell_no, piece_type: c.piece_type, height: b.now_heights?.[String(c.cell_no)] ?? c.start_height }))} size={size} D={D} photos={photos} rows={rows} onRows={setRows}
                start={[...was.slice(0, -1), (was[was.length - 1] ?? 0) + 1]} why={`The place of piece ${h.cell_no} is not free any more. Set the rows with it back in: it goes in under its own number.`} />
              <div className="flex gap-2"><Button kind="ghost" onClick={() => setPack(null)}>Cancel</Button>
                <Button full disabled={!packed} onClick={() => { if (packed) send(h, 'batch', { ...rowsPayload(packed, rows!, size), ...(b.holder_size ? {} : { holder_size: D }) }); }}>Put back with these rows</Button></div></div>; })()}
        </Card>); })}</div>
      {more && <Sheet label={`More for ${peShown(more.piece_no).code}`} title={<PeCode no={more.piece_no} />} width="max-w-sm" onScrim={closeMore} action={<button type="button" onClick={closeMore} className="press btn-ghost min-h-11 shrink-0 rounded-xl px-3">Close</button>}>
        <div className="space-y-3">
          {/* released with its latest recorded height (owner 16-12-2026: no typed height); never for a rejected piece */}
          {more.decision === 'OK' && <><Button full kind="secondary" onClick={() => send(more, 'stock')}>Release to stock · {f2(more.height)} mm</Button>
            <p className="text-xs text-slate-600">Free for another batch; it stays in the box it lies in.</p></>}
          {!scrap ? <Button full kind="danger" onClick={() => setScrap(true)}>Scrap…</Button> : <>
            <input autoFocus value={val} onChange={(e) => setVal(e.target.value)} aria-label="Scrap reason" placeholder="Why scrap?" className="h-12 w-full rounded-xl border border-slate-300 px-3" />
            <Button full kind="danger" disabled={!val.trim()} onClick={() => send(more, 'scrap', { reason: val.trim() })}>Scrap this piece</Button></>}
        </div>
      </Sheet>}
      {pinEl}{adminEl}
    </Page>);
}
