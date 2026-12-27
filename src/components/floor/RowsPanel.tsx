'use client';
// Rows on the holder (0162, 24-12-2026): read from the plotting photo, corrected with − / +, checked against the number of pieces, shown on the
// holder. For pieces that keep their numbers (Hold and re-pack, an old batch without rows, back from the hold box). Make a batch has its own
// editor and uses only the photo reading from here. Every rule is in lib/layout.
import { useEffect, useEffectEvent, useState } from 'react';
import HolderGrid from '@/components/HolderGrid';
import PlotPhoto from '@/components/PlotPhoto';
import { Swap } from '@/components/ui';
import { type Layout, packRows, rowsProblem } from '@/lib/layout';
import type { PhotoRef } from '@/lib/photos';
import { readRows } from '@/lib/readRows';
import { RowSteps } from './HolderEditor';

const sum = (r: number[]) => r.reduce((a, b) => a + b, 0);
/** Reads the last photo by itself as soon as it is there, and fills the rows in when they make exactly n pieces. Rows a person has already set
 *  (hand) for that many pieces are never replaced: the photo's rows are offered instead. n = pieces that go in; now = the rows used now */
export function ReadRows({ photos, n, now, hand, onRows, anyCount }: { photos: Pick<PhotoRef, 'id' | 'path'>[]; n: number; now: number[] | null; hand: boolean; onRows: (rows: number[]) => void; /** Make a batch: rows for another number of pieces may be used too */ anyCount?: boolean }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [got, setGot] = useState<number[] | null>(null); const [again, setAgain] = useState(0);
  const photo = photos[photos.length - 1]; const id = photo?.id;
  const fits = (r: number[]) => sum(r) === n || (!n && !!anyCount); const same = (r: number[]) => r.join() === now?.join();
  const fill = useEffectEvent((r: number[]) => { if (fits(r) && !same(r) && !(hand && now && fits(now))) onRows(r); });
  const read = useEffectEvent((live: () => boolean) => { setBusy(true); setErr(null); setGot(null);
    void readRows(photo).then((r) => { if (live()) { setGot(r); fill(r); } }, (e: Error) => { if (live()) setErr(e.message); }).finally(() => { if (live()) setBusy(false); }); });
  useEffect(() => { if (!id) return; let on = true; read(() => on); return () => { on = false; }; }, [id, again]);
  // a piece held after the photo was read: the rows may fit now. Not in Make a batch: there the count passes every number while pieces are picked
  useEffect(() => { if (got && !anyCount) fill(got); }, [n, got, anyCount]);
  if (!photo) return <p className="text-sm text-slate-600">Take the plotting photo: the rows are read from it. Or set them by hand.</p>;
  const link = (text: string) => <button type="button" onClick={() => onRows(got!)} className="press mt-1 block min-h-11 font-semibold underline">{text}</button>;
  return <div className="space-y-2">
    {got && (fits(got) ? <div role="status" className="text-sm text-slate-700">{same(got) ? <>Read from the photo: <b className="tabular-nums">{got.join('-')}</b>. Check it against the holder.</>
        : <>The photo shows <b className="tabular-nums">{got.join('-')}</b>.{link(`Use ${got.join('-')}`)}</>}</div>
      : <div role="alert" className="rounded-xl bg-amber-400/15 px-3 py-2 text-sm text-amber-900">The photo shows <b className="tabular-nums">{got.join('-')}</b> = {sum(got)} pieces, but {n} go in. Check the pieces and the photo.
        {anyCount && !same(got) && link(`Use ${got.join('-')} anyway`)}</div>)}
    {err && <p role="status" className="text-sm text-slate-700">{err}</p>}
    <button type="button" disabled={busy} onClick={() => setAgain((x) => x + 1)} className="press min-h-11 w-full rounded-xl px-4 text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-300 disabled:opacity-60"><Swap on={busy} busy="Reading the rows from the photo…">Read the rows again</Swap></button>
  </div>;
}

type Piece = { id?: string; cell_no: number; piece_type: 'seed' | 'block'; height?: number | string | null };
export default function RowsPanel({ cells, size, D, photos, plot, rows, start, onRows, why }: { /** the batch's own plotting photo, shown when there is no new one */ plot?: string | null; cells: Piece[]; /** seed size, mm */ size: number; /** holder Ø, mm */ D: number; photos: Pick<PhotoRef, 'id' | 'path'>[];
  /** null = not set */ rows: number[] | null; /** what − / + starts from */ start?: Layout['rows'] | null; onRows: (rows: number[] | null) => void; /** why the rows are asked for */ why: string }) {
  const ok = size > 0 && D > size; const problem = rows && ok ? rowsProblem(rows, cells.length, size, D) : null; const packed = rows && !problem ? packRows(cells, rows, size) : null;
  return (
    <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm" aria-label="Rows on the holder">
      <div className="flex items-baseline justify-between gap-2"><h3 className="font-semibold">Rows on the holder</h3><span className="text-sm tabular-nums text-slate-600">{rows ? <b className="text-slate-900">{rows.join('-')}</b> : 'not set'} · {cells.length} pcs</span></div>
      <p className="text-sm text-slate-600">{why}</p>
      {!ok ? <p className="text-sm text-amber-800">Enter the holder Ø and the seed size first.</p> : <>
        <PlotPhoto photo={photos[photos.length - 1] ?? null} src={plot} alt="Plotting photo" />
        <ReadRows photos={photos} n={cells.length} now={rows} hand={!!rows} onRows={onRows} />
        {rows ? <div className="space-y-2 rounded-xl bg-slate-500/5 p-3" aria-label="Pieces per row"><RowSteps rows={rows} onChange={onRows}>
            <button type="button" onClick={() => onRows(null)} className="press min-h-11 rounded-xl px-3 text-slate-600">Clear</button></RowSteps></div>
          : <button type="button" onClick={() => onRows(start?.length ? start : [1])} className="press min-h-11 w-full rounded-xl px-4 text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-300">Set the rows by hand</button>}
        {problem && <p role="alert" className="rounded-xl bg-amber-400/15 px-3 py-2 text-sm text-amber-900">{problem}</p>}
        {packed && <><HolderGrid D={D} size={size} label="New places" className="mx-auto w-full max-w-[420px]" cells={packed.map((c) => ({ row: c.row, col: c.col, x: c.x, y: c.y, no: c.cell_no, main: Number(c.height) > 0 ? Number(c.height).toFixed(2) : null, look: c.piece_type, aria: `Piece ${c.cell_no}` }))} />
          <p className="text-center text-xs text-slate-600">Every piece keeps its number; a held piece leaves a gap.</p></>}
      </>}
    </section>);
}
