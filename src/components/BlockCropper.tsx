'use client';
// Block cropper (owner 24-12-2026): one plotting / growth photo → one straight picture per block or seed, without AI. The rows come from the
// saved holder layout, the lines from the picture. The operator looks at the numbered outlines, taps a wrong one to fix it, saves all at once.
// The app's own surfaces in light and dark (0162, 24-12-2026); only the lines on the photo keep fixed strong colours. Pieces, rows and names: lib/blockCrops · pictures: lib/blockImage.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Spinner } from '@/components/ui';
import { type CropCell, cellsInCycle, cropName, cropRows, cropTakenAt, type CycleTimes, parseRows, photoCycle, rowsKnown } from '@/lib/blockCrops';
import { batchName } from '@/lib/batchName';
import { cropBlock, encodeCrop, findBlocks, findPixels, freeCanvas, NO_MEMORY, openPhoto, turnPhoto } from '@/lib/blockImage';
import { type CropBatch, type CropItem, cropCells, saveCropItems } from '@/lib/cropSave';
import Num from '@/components/Num';
import { usePinGate } from '@/components/SignOff';
import { act } from '@/lib/floor';
import { holderMm, packRows, rowsPayload, rowsProblem } from '@/lib/layout';
import { type CropJob, cropsSaved } from '@/lib/cropJob';
import { uuid } from '@/lib/outbox';
import { peShown, usePeNames } from '@/lib/peNames';
import { originalPhoto, uploadCrops } from '@/lib/photos';
import type { Box, Cut, Found, Pt } from '@/lib/plateDetect';
import { announce } from '@/lib/saved';
import { useSession } from '@/lib/session';
import { forgetThumbs, photoCaption } from '@/lib/thumbs';

/** memory errors as the browsers word them; anything else keeps its own message */
const plain = (e: unknown) => { const m = (e as Error)?.message ?? ''; return (e as Error)?.name === 'RangeError' || /memory|allocation|getImageData|canvas/i.test(m) ? NO_MEMORY : m || NO_MEMORY; };
type Block = { q: Pt[]; c: Cut[]; conf: number; touched?: boolean };
const WEAK = 0.55; const LINE = '#4ade80', WARN = '#fbbf24', SEL = '#38bdf8';
const toBlocks = (f: Found, k: number): Block[] => f.quads.map((q, i) => ({ q: q.map(([x, y]): Pt => [x / k, y / k]), c: [...f.cuts[i]], conf: f.conf[i] }));
const mix = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
/** the outline with its cut corners */
const outline = (b: Block): Pt[] => b.q.flatMap((p, i) => { const c = b.c[i]; return c ? [mix(p, b.q[(i + 3) % 4], c[0]), mix(p, b.q[(i + 1) % 4], c[1])] : [p]; });
const pts = (ps: Pt[]) => ps.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ');
const middle = (q: Pt[]): Pt => [q.reduce((s, p) => s + p[0], 0) / 4, q.reduce((s, p) => s + p[1], 0) / 4];
const btn = 'press inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold disabled:opacity-50';
const ghost = 'btn-glass text-slate-900', on = 'ui-picked';

export default function BlockCropper({ job, onClose, hidden = false }: { job: CropJob; onClose: () => void; hidden?: boolean }) {
  const { boot, can, person } = useSession(); const { gate, pinEl } = usePinGate();
  const [data, setData] = useState<{ cells: CropCell[]; cycles: CycleTimes[]; batch: CropBatch | null } | null>(null);
  const [rowsAsk, setRowsAsk] = useState(false); const [rowsSaved, setRowsSaved] = useState<string | null>(null); const [dia, setDia] = useState(''); const [seed, setSeed] = useState(''); const [pick, setPick] = useState(0); const photo = job.photos[pick];
  const cycle = data ? job.cycle ?? photoCycle({ cycle_no: photo.cycle_no, taken_at: photo.taken_at }, data.cycles) : null;
  const cells = useMemo(() => (data && cycle != null ? cellsInCycle(data.cells ?? [], cycle) : []), [data, cycle]);
  const known = rowsKnown(cells); const name = usePeNames(cells.map((c) => c.piece_no));
  const canvas = useRef<HTMLCanvasElement | null>(null); const [size, setSize] = useState<{ c: HTMLCanvasElement; v: number } | null>(null);
  const [rowText, setRowText] = useState<string | null>(null);   // null = the rows of the layout
  const [found, setFound] = useState<Found[]>([]); const [blocks, setBlocks] = useState<Block[] | null>(null); const kRef = useRef(1);
  const [sel, setSel] = useState<number | null>(null); const [area, setArea] = useState<Box | null>(null); const [marking, setMarking] = useState(false);
  const [busy, setBusy] = useState<string | null>('Opening the photo…'); const [err, setErr] = useState<string | null>(null); const [saveErr, setSaveErr] = useState<string | null>(null);
  const [editRows, setEditRows] = useState(false); const [tries, setTries] = useState(0);
  const rows = rowText != null ? parseRows(rowText) : cropRows(cells); const total = rows.reduce((a, b) => a + b, 0);
  const shown = peShown(job.batchNo ?? 'Batch', job.hint); const title = batchName(shown.info?.now_machine ?? job.machine, job.run) || shown.code;   // without the cycle: that is the photo's, below it

  useEffect(() => { let live = true; setErr(null); cropCells(job.batchId).then((d) => { if (live) setData(d); }, (e) => { if (live) { setErr(e.message); setBusy(null); } }); return () => { live = false; }; }, [job.batchId, tries]);
  // the photo, once per pick
  useEffect(() => {
    let live = true; setBusy('Opening the photo…'); setErr(null); setBlocks(null); setSel(null); setArea(null); setSize(null);
    void (async () => {
      try {
        const b = await originalPhoto(photo); if (!live) return;
        if (!b) { setErr('The full photo could not be loaded. Check the connection and try again.'); setBusy(null); return; }
        const c = await openPhoto(b); if (!live) { freeCanvas(c); return; }
        freeCanvas(canvas.current); canvas.current = c; setSize({ c, v: Date.now() });
      } catch (e) { if (live) { const m = plain(e); setErr(m); setBusy(null); announce({ level: 'fail', title: 'Photo not opened', sub: m }); } }
    })();
    return () => { live = false; };
  }, [photo, tries]);
  useEffect(() => () => { freeCanvas(canvas.current); canvas.current = null; }, []);

  const seek = useRef<AbortController | null>(null);
  const run = useCallback(async (useRows: number[] | null, n: number, box: Box | null) => {
    const c = canvas.current; if (!c || !n) return;
    seek.current?.abort(); const ctl = new AbortController(); seek.current = ctl;
    setBusy('Finding the blocks…'); setErr(null); setSel(null);
    try {
      const { img, k } = findPixels(c); kRef.current = k;
      const f = await findBlocks({ img, rows: useRows, total: n, box: box && (box.map((v) => v * k) as Box) }, ctl.signal); if (ctl.signal.aborted) return;
      setFound(f); setBlocks(f.length ? toBlocks(f[0], k) : null);
      if (!f.length) setErr('The blocks were not found. Tap Mark area and draw a box round all of them.');
      else if (!useRows && f[0].rows) setRowText(f[0].rows.join(' '));
    } catch (e) {
      if (ctl.signal.aborted) return; const m = plain(e);
      if (m === NO_MEMORY) { setErr(m); announce({ level: 'fail', title: 'Blocks not looked for', sub: m }); }
      else setErr('The blocks were not found. Tap Mark area and draw a box round all of them.'); }
    finally { if (!ctl.signal.aborted) setBusy(null); }
  }, []);
  // found as soon as both the photo and the pieces are here. Saved rows: used as they are. An older batch: rows read from the photo by the number of pieces
  useEffect(() => {
    if (!size || !data) return;
    if (!cells.length) { setBusy(null); setErr('This batch has no pieces for this cycle.'); return; }
    setRowText(null); setEditRows(!known); void run(known ? cropRows(cells) : null, cells.length, null);
    return () => seek.current?.abort();   // another photo picked: an answer for the old one is dropped
  }, [size, data, cells, known, run]);

  const turn = () => { if (!canvas.current) return;
    try { canvas.current = turnPhoto(canvas.current); } catch (e) { setErr(plain(e)); announce({ level: 'fail', title: 'Photo not turned', sub: plain(e) }); return; }
    setArea(null); setBlocks(null); setSize({ c: canvas.current, v: Date.now() }); };
  const right = !!blocks && blocks.length === cells.length;
  const weak = blocks?.filter((b) => b.conf < WEAK && !b.touched).length ?? 0;

  // one set of crops per outline: a second Save after a dropped connection sends the same photos again, never new ones
  const made = useRef<{ key: string; crops: { id: string; path: string; blob: Blob; taken_at: string }[] } | null>(null);
  const save = async () => {
    if (!blocks || !right || !canvas.current || cycle == null) return;
    setSaveErr(null); setSel(null);
    try {
      const key = JSON.stringify([photo.id, size?.v, blocks.map((b) => [b.q, b.c])]);
      if (made.current?.key !== key) {
        const at = cropTakenAt(photo.taken_at), d = new Date(), site = boot?.site.code ?? 'SITE', dir = `${site}/${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}`; const crops = [];
        for (const [i, b] of blocks.entries()) {
          setBusy(`Cutting ${i + 1} of ${blocks.length}…`); await new Promise((ok) => setTimeout(ok));
          const c = cropBlock(canvas.current, b.q, b.c); const blob = await encodeCrop(c).finally(() => freeCanvas(c)); const id = uuid();
          crops.push({ id, blob, taken_at: at, path: `${dir}/${cropName({ machine: job.machine, run: job.run, batchNo: job.batchNo, cycle, n: cells[i].cell_no })}_${id}.jpg` });
        }
        made.current = { key, crops };
      }
      const { crops } = made.current; let sent = 0; setBusy(`Sending 0 of ${crops.length}…`);
      if (!(await uploadCrops(crops, (n) => { sent = n; setBusy(`Sending ${n} of ${crops.length}…`); }))) { setSaveErr(`${sent} of ${crops.length} sent. Check the Wi-Fi and tap Save again: only the rest is sent.`); setBusy(null); return; }
      setBusy('Saving…');
      await saveCropItems(job.batchId, cells.map((c, i): CropItem => ({ type: c.piece_type, id: c.piece_id, photo: { id: crops[i].id, path: crops[i].path, taken_at: crops[i].taken_at } })), can('stock.purchase'));
      forgetThumbs(cells.map((c) => ({ kind: c.piece_type, id: c.piece_id }))); cropsSaved(job.batchId);
      announce({ level: 'small', title: `${crops.length} block photos saved` }); onClose();
    } catch (e) { setSaveErr((e as Error).message || 'Not saved. Tap Save again.'); setBusy(null); }
  };

  // "Save rows to batch" (0162): an old batch without rows gets the rows checked here, once. Later corrections: Correct layout (Shift Incharge / Admin)
  const bt = data?.batch ?? null; const now = (data?.cells ?? []).filter((c) => c.held_at_cycle == null).length ?? 0;
  const inOrder = cells.every((c, i) => !i || cells[i - 1].cell_no < c.cell_no);   // numbers that do not follow the places are set right in Correct layout
  const mayRows = !!bt && !known && !bt.layout && ['loaded', 'growing'].includes(bt.status) && can('floor.load_batch') && cells.length > 0 && now === cells.length && inOrder && !job.after;
  const rowsSize = Number(bt?.seed_size) || Number(seed) || 0, savedD = holderMm(bt?.holder_size, rowsSize), rowsD = savedD ?? (Math.round(Number(dia)) || 0);
  const saveRows = () => {
    setSaveErr(null); if (!bt || !person) return; const bad = rowsProblem(rows, cells.length, rowsSize, rowsD); if (bad) return setSaveErr(bad);
    gate(`Save rows ${rows.join('-')}`, async () => {
      await act('layout.correct', { batch_id: job.batchId, layout_version: bt.layout_version ?? 0, ...rowsPayload(packRows(cells, rows, rowsSize)!, rows, rowsSize), ...(savedD ? {} : { holder_size: rowsD }) }, person.id);
      setRowsSaved(rows.join('-')); setRowsAsk(false); });
  };

  const update = (b: Block) => setBlocks((l) => l!.map((x, i) => (i === sel ? { ...b, touched: true } : x)));
  const cell = sel != null ? cells[sel] : null;
  return createPortal(
    <div className={`fixed inset-0 z-[65] select-none flex-col print:hidden bg-(--app-bg) text-slate-900 ${hidden ? 'hidden' : 'flex'}`} role="dialog" aria-modal="true" aria-label="Crop blocks">
      <div className="flex min-h-14 items-center gap-3 px-3 pt-[max(0.25rem,env(safe-area-inset-top))]">
        <div className="min-w-0 flex-1"><p className="truncate font-semibold">{title}</p>
          <p className="truncate text-xs text-slate-600">{cycle != null ? `Cycle ${cycle} · ${cells.length} pcs` : 'Crop blocks'}{known && rows.length > 0 && ` · rows ${rows.join('-')}`}</p></div>
        <button type="button" onClick={onClose} disabled={!!busy && /^(Sending|Saving)/.test(busy)} className={`${btn} ${ghost}`}>{job.after ? 'Skip' : 'Close'}</button>
      </div>
      {job.photos.length > 1 && sel == null && <div className="flex shrink-0 gap-2 overflow-x-auto px-3 pb-2" role="group" aria-label="Photo to crop">
        {job.photos.map((p, i) => <button key={p.id} type="button" aria-pressed={i === pick} disabled={!!busy} onClick={() => setPick(i)} className={`min-h-10 shrink-0 rounded-full px-3 text-sm font-semibold disabled:opacity-60 ${i === pick ? on : ghost}`}>
          {photoCaption({ kind: p.kind, cycle_no: p.cycle_no ?? job.cycle, entity_type: p.cycle_no == null && job.cycle == null ? 'batch' : 'cycle' })}{p.cycle_no == null && data && job.cycle == null ? ` · C${photoCycle(p, data.cycles)}` : ''}</button>)}</div>}

      <div className="relative min-h-0 flex-1 overflow-hidden">
        {size && (sel != null && blocks
          ? <Editor key={sel} photo={size.c} block={blocks[sel]} onChange={update} />
          : <Overview photo={size.c} v={size.v} blocks={blocks} nos={cells.map((c) => c.cell_no)} marking={marking} onTap={busy ? () => {} : setSel}
              onMark={(b) => { setMarking(false); setArea(b); void run(total === cells.length ? rows : known ? cropRows(cells) : null, cells.length, b); }} />)}
        {busy && <div role="status" aria-live="polite" className="absolute inset-0 flex items-center justify-center bg-(--app-bg)/45">
          <span className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold surface text-slate-900 !rounded-full"><Spinner size={14} current />{busy}</span></div>}
      </div>

      <div className="max-h-[45dvh] shrink-0 space-y-2 overflow-y-auto px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 lg:mx-auto lg:w-full lg:max-w-3xl">
        {(err || saveErr) && <p role="alert" className="rounded-xl px-3 py-2 text-sm font-medium bg-red-50 text-red-800">{saveErr ?? err}</p>}
        {err && !blocks && (!data || !size) && <button type="button" onClick={() => setTries((t) => t + 1)} className={`${btn} w-full ${ghost}`}>Try again</button>}
        {sel != null && blocks && cell ? <>
          <p className="text-center text-sm font-semibold">No. {cell.cell_no} · {name(cell.piece_no).code}{name(cell.piece_no).serial && <span className="text-xs font-normal text-slate-500"> {name(cell.piece_no).serial}</span>}</p>
          <EditBar block={blocks[sel]} onChange={update} onReset={() => { const f = found[0]; if (f) setBlocks((l) => l!.map((x, i) => (i === sel ? toBlocks(f, kRef.current)[i] : x))); }} />
          <div className="flex gap-2">
            <button type="button" onClick={() => setSel((sel + blocks.length - 1) % blocks.length)} aria-label="Previous block" className={`${btn} ${ghost}`}>‹</button>
            <button type="button" onClick={() => setSel(null)} className={`${btn} flex-1 ${on}`}>Done</button>
            <button type="button" onClick={() => setSel((sel + 1) % blocks.length)} aria-label="Next block" className={`${btn} ${ghost}`}>›</button></div>
        </> : <>
          {found.length > 1 && <div className="space-y-1.5"><p className="text-sm font-semibold text-amber-800">Which rows are right?</p><div className="flex gap-2">
            {found.map((f, i) => <button key={i} type="button" disabled={!!busy} onClick={() => { setFound([f, ...found.filter((x) => x !== f)]); setBlocks(toBlocks(f, kRef.current)); setRowText(f.rows!.join(' ')); }} className={`${btn} flex-1 ${i === 0 ? on : ghost}`}>{f.rows!.join('-')}</button>)}</div></div>}
          {editRows && cells.length > 0 && <div className="flex items-end gap-2">
            <label className={`min-w-0 flex-1 text-xs font-medium ${known ? 'text-slate-700' : 'text-amber-800'}`}>{known ? 'Pieces in each row' : 'This batch has no saved rows. Check the pieces in each row'}
              <input value={rowText ?? rows.join(' ')} onChange={(e) => setRowText(e.target.value)} inputMode="text" aria-label="Pieces in each row" className="mt-1 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base tabular-nums text-slate-900" /></label>
            <button type="button" disabled={!!busy || total !== cells.length} onClick={() => void run(rows, total, area)} className={`${btn} ${ghost}`}>Find</button></div>}
          {editRows && total !== cells.length && cells.length > 0 && <p className="text-xs text-amber-800">These rows make {total} pieces, the batch has {cells.length}.</p>}
          {blocks && !marking && <p className="text-center text-sm text-slate-700">{weak > 0 ? <><b className="text-amber-800">{weak} to check</b> (yellow). </> : ''}Check that the numbers match the holder. Tap a block to fix it.</p>}
          {marking && <p className="text-center text-sm font-semibold text-amber-800">Draw a box round all the blocks</p>}
          <div className="flex gap-2">
            <button type="button" onClick={turn} disabled={!!busy || !size} className={`${btn} flex-1 !px-2 ${ghost}`}>⟳ Turn</button>
            <button type="button" onClick={() => setMarking((x) => !x)} aria-pressed={marking} disabled={!!busy || !size} className={`${btn} flex-1 !px-2 ${marking ? on : ghost}`}>Mark area</button>
            {!editRows && <button type="button" onClick={() => setEditRows(true)} disabled={!!busy || !cells.length} className={`${btn} flex-1 !px-2 ${ghost}`}>Rows</button>}</div>
          {rowsSaved ? <p role="status" className="rounded-xl bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">Rows {rowsSaved} saved on the batch.</p>
            : mayRows && blocks && !marking && (rowsAsk ? <div className="space-y-2 rounded-xl bg-white p-3 ring-1 ring-inset ring-slate-300" role="group" aria-label="Save rows to batch">
              <p className="text-sm">Save <b className="tabular-nums">{rows.join('-')}</b> on the batch: {total} pieces, numbers stay as they are.</p>
              {(!savedD || !bt?.seed_size) && <div className="grid grid-cols-2 gap-2">
                {!savedD && <Num label="Holder Ø" unit="mm" value={dia} onChange={setDia} />}{!bt?.seed_size && <Num label="Seed size" unit="mm" value={seed} onChange={setSeed} />}</div>}
              <div className="flex gap-2"><button type="button" onClick={() => setRowsAsk(false)} className={`${btn} flex-1 ${ghost}`}>Cancel</button>
                <button type="button" onClick={saveRows} disabled={!!busy || total !== cells.length} className={`${btn} flex-1 ${on}`}>Save rows · PIN</button></div></div>
              : <button type="button" onClick={() => setRowsAsk(true)} disabled={!!busy || total !== cells.length} className={`${btn} w-full ${ghost}`}>Save rows to batch</button>)}
          <button type="button" onClick={() => void save()} disabled={!!busy || !right || (!known && total !== cells.length)} className="press h-14 w-full rounded-2xl btn-liquid text-lg font-semibold disabled:opacity-50">{!blocks ? 'Save all' : known ? `Save all ${blocks.length} blocks` : `Rows are right · save ${blocks.length} blocks`}</button>
        </>}
      </div>
      {pinEl}
    </div>, document.body);
}

/** the space a picture may take, measured */
function useBox() {
  const ref = useRef<HTMLDivElement>(null); const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => { const el = ref.current; if (!el) return; const f = () => setBox({ w: el.clientWidth, h: el.clientHeight }); f(); const o = new ResizeObserver(f); o.observe(el); return () => o.disconnect(); }, []);
  return { ref, box };
}
/** part of the open photo drawn at the sharpness of this screen (only this small copy is on the page, never the big one) */
function Part({ photo, view, w, h, v }: { photo: HTMLCanvasElement; view: [number, number, number, number]; w: number; h: number; v?: number }) {
  const ref = useRef<HTMLCanvasElement>(null); const [x, y, vw, vh] = view;
  useEffect(() => { const c = ref.current; if (!c) return; const d = Math.min(3, window.devicePixelRatio || 1); c.width = Math.round(w * d); c.height = Math.round(h * d);
    const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.drawImage(photo, x, y, vw, vh, 0, 0, c.width, c.height); return () => freeCanvas(c); }, [photo, x, y, vw, vh, w, h, v]);
  return <canvas ref={ref} aria-hidden className="absolute left-0 top-0" style={{ width: w, height: h }} />;
}

function Overview({ photo, v, blocks, nos, marking, onTap, onMark }: { photo: HTMLCanvasElement; v: number; blocks: Block[] | null; /** the number each piece has in the app */ nos: number[]; marking: boolean; onTap: (i: number) => void; onMark: (b: Box) => void }) {
  const { ref, box } = useBox(); const [drag, setDrag] = useState<Box | null>(null); const id = useRef<number | null>(null);
  const k = box ? Math.min(box.w / photo.width, box.h / photo.height) : 0; const w = photo.width * k, h = photo.height * k;
  const at = (e: React.PointerEvent): Pt => { const r = e.currentTarget.getBoundingClientRect(); return [Math.max(0, Math.min(photo.width, (e.clientX - r.left) / k)), Math.max(0, Math.min(photo.height, (e.clientY - r.top) / k))]; };
  const px = 1 / (k || 1);
  return (
    <div ref={ref} className="absolute inset-0 flex items-center justify-center">
      {k > 0 && <div className="relative" style={{ width: w, height: h }}>
        <Part photo={photo} view={[0, 0, photo.width, photo.height]} w={w} h={h} v={v} />
        <svg viewBox={`0 0 ${photo.width} ${photo.height}`} width={w} height={h} className="absolute left-0 top-0" style={{ touchAction: marking ? 'none' : 'manipulation' }}
          onPointerDown={(e) => { if (!marking || id.current != null) return; e.currentTarget.setPointerCapture(e.pointerId); id.current = e.pointerId; const [x, y] = at(e); setDrag([x, y, x, y]); }}
          onPointerMove={(e) => { if (drag && e.pointerId === id.current) { const [x, y] = at(e); setDrag([drag[0], drag[1], x, y]); } }}
          onPointerCancel={() => { id.current = null; setDrag(null); }}
          onPointerUp={(e) => { if (!drag || e.pointerId !== id.current) return; id.current = null; setDrag(null); const b: Box = [Math.min(drag[0], drag[2]), Math.min(drag[1], drag[3]), Math.max(drag[0], drag[2]), Math.max(drag[1], drag[3])]; if ((b[2] - b[0]) * k > 40 && (b[3] - b[1]) * k > 40) onMark(b); }}>
          {blocks?.map((b, i) => { const [x, y] = middle(b.q); const col = b.touched ? SEL : b.conf < WEAK ? WARN : LINE; const s = Math.min(22 * px, Math.abs(b.q[1][0] - b.q[0][0]) * 0.5);
            return <g key={i} role="button" tabIndex={marking ? -1 : 0} aria-label={`Block ${nos[i] ?? i + 1}${b.conf < WEAK && !b.touched ? ', check' : ''}`} style={{ cursor: marking ? 'crosshair' : 'pointer' }}
              onClick={() => { if (!marking) onTap(i); }} onKeyDown={(e) => { if (e.key === 'Enter' && !marking) onTap(i); }}>
              <polygon points={pts(outline(b))} fill="rgba(0,0,0,0.01)" stroke="rgba(0,0,0,0.6)" strokeWidth={3.5 * px} strokeLinejoin="round" />
              <polygon points={pts(outline(b))} fill="none" stroke={col} strokeWidth={1.75 * px} strokeLinejoin="round" />
              <text x={x} y={y} fontSize={s} fontWeight={700} textAnchor="middle" dominantBaseline="central" fill="#fff" stroke="#000" strokeWidth={s * 0.18} paintOrder="stroke">{nos[i] ?? i + 1}</text></g>; })}
          {drag && <rect x={Math.min(drag[0], drag[2])} y={Math.min(drag[1], drag[3])} width={Math.abs(drag[2] - drag[0])} height={Math.abs(drag[3] - drag[1])} fill="rgba(56,189,248,0.15)" stroke={SEL} strokeWidth={2 * px} />}
        </svg></div>}
    </div>);
}

/** one block, large: drag a corner, a cut, or the whole outline */
function Editor({ photo, block, onChange }: { photo: HTMLCanvasElement; block: Block; onChange: (b: Block) => void }) {
  const { ref, box } = useBox();
  const [view] = useState<[number, number, number, number]>(() => { const xs = block.q.map((p) => p[0]), ys = block.q.map((p) => p[1]); const s = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 1.5; const [x, y] = middle(block.q); return [x - s / 2, y - s / 2, s, s]; });
  const side = box ? Math.max(0, Math.min(box.w, box.h) - 8) : 0; const k = side / view[2]; const px = 1 / (k || 1);
  const drag = useRef<{ id: number; at: Pt; b: Block; what: number | 'all' | [number, 0 | 1] } | null>(null);
  const start = (what: number | 'all' | [number, 0 | 1]) => (e: React.PointerEvent) => { e.stopPropagation(); e.preventDefault(); (e.currentTarget as Element).setPointerCapture(e.pointerId); drag.current = { id: e.pointerId, at: [e.clientX, e.clientY], b: block, what }; };
  const move = (e: React.PointerEvent) => {
    const d = drag.current; if (!d || d.id !== e.pointerId) return; const dx = (e.clientX - d.at[0]) / k, dy = (e.clientY - d.at[1]) / k; const { b, what } = d;
    if (what === 'all') onChange({ ...b, q: b.q.map(([x, y]): Pt => [x + dx, y + dy]) });
    else if (typeof what === 'number') { const q = b.q.map((p, i): Pt => (i === what ? [p[0] + dx, p[1] + dy] : p)); if (convex(q)) onChange({ ...b, q }); }
    else { const [i, s] = what; const c = b.c[i]; if (!c) return; const p = b.q[i], o = b.q[(i + (s ? 1 : 3)) % 4]; const ux = o[0] - p[0], uy = o[1] - p[1];
      const t = Math.max(0.08, Math.min(0.92, c[s] + (dx * ux + dy * uy) / (ux * ux + uy * uy))); onChange({ ...b, c: b.c.map((x, j) => (j === i ? (s ? [c[0], t] : [t, c[1]]) as Cut : x)) }); }
  };
  const up = () => { drag.current = null; };
  const knob = (p: Pt, what: number | [number, 0 | 1], label: string, colour: string) => (
    <g key={label} role="slider" aria-label={label} aria-valuenow={0} onPointerDown={start(what)} style={{ cursor: 'grab', touchAction: 'none' }}>
      <circle cx={p[0]} cy={p[1]} r={24 * px} fill="rgba(0,0,0,0.01)" /><circle cx={p[0]} cy={p[1]} r={9 * px} fill="rgba(255,255,255,0.25)" stroke="#000" strokeWidth={4 * px} /><circle cx={p[0]} cy={p[1]} r={9 * px} fill="none" stroke={colour} strokeWidth={2 * px} /></g>);
  return (
    <div ref={ref} className="absolute inset-0 flex items-center justify-center">
      {side > 0 && <div className="relative" style={{ width: side, height: side }}>
        <Part photo={photo} view={view} w={side} h={side} />
        <svg viewBox={view.join(' ')} width={side} height={side} className="absolute left-0 top-0" style={{ touchAction: 'none' }} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <polygon points={pts(outline(block))} fill="rgba(56,189,248,0.06)" stroke={SEL} strokeWidth={2 * px} strokeLinejoin="round" onPointerDown={start('all')} style={{ cursor: 'move' }} />
          {block.q.map((p, i) => { const c = block.c[i]; return c ? [knob(mix(p, block.q[(i + 3) % 4], c[0]), [i, 0], `Cut ${NAMES[i]} a`, WARN), knob(mix(p, block.q[(i + 1) % 4], c[1]), [i, 1], `Cut ${NAMES[i]} b`, WARN)] : knob(p, i, `Corner ${NAMES[i]}`, '#fff'); })}
        </svg></div>}
    </div>);
}
const NAMES = ['top left', 'top right', 'bottom right', 'bottom left']; const ARROWS = ['◤', '◥', '◢', '◣'];
const convex = (q: Pt[]) => q.every((a, i) => { const b = q[(i + 1) % 4], c = q[(i + 2) % 4]; return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) > 0; });

function EditBar({ block, onChange, onReset }: { block: Block; onChange: (b: Block) => void; onReset: () => void }) {
  return (
    <div className="flex items-center gap-1.5"><span className="mr-auto text-sm font-medium">Cut corner</span>
      {([0, 1, 3, 2] as const).map((i) => { const cut = !!block.c[i]; return <button key={i} type="button" aria-pressed={cut} aria-label={`Cut corner ${NAMES[i]}`} onClick={() => onChange({ ...block, c: block.c.map((x, j) => (j === i ? (cut ? 0 : [0.3, 0.3]) as Cut : x)) })}
        className={`press h-11 w-11 rounded-xl text-lg leading-none ${cut ? 'bg-amber-500 text-slate-950' : ghost}`}>{ARROWS[i]}</button>; })}
      <button type="button" onClick={onReset} className={`${btn} !px-3 ${ghost}`}>Reset</button></div>);
}
