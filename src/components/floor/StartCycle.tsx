'use client';
import RunPicker from '@/components/RunPicker';
import { useState } from 'react';
import PhotoInput from '@/components/PhotoInput';
import PhotoView from '@/components/PhotoView';
import SignOff from '@/components/SignOff';
import Link from 'next/link';
import { act, type Batch, batchTitle, batchWhere, depositionArea, firstRunNo, type Machine, nextCycleNo, type PieceRow, serverGridCells, suggestRunNo, useFloor } from '@/lib/floor';
import { batchTag } from '@/lib/batchName';
import { BatchName } from '@/components/ui';
import { DepositionBar, PiecePicker } from './LoadBatch';
import type { PhotoRef } from '@/lib/photos';
import { useBatchMade } from '@/lib/batchMade';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { fromLocalInput, toLocalInput } from './time';
import { PreGrowth } from './Sop';
import { setBacklog } from '@/lib/sop';

const input = 'mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3';

/** Which batch goes in (owner 03-12-2026): a machine runs one batch at a time, and any waiting batch can start on any cleaned machine.
 *  The machine's own batch (loaded here / last cycle here) comes first, then the batches waiting in the Batches area. */
export default function StartCycle({ m, done, pick }: { m: Machine; done: () => void; pick?: string | null }) {
  const { floor } = useFloor();
  const choices: Batch[] = m.state === 'loaded' && m.batch ? [m.batch]
    : [...(m.batch ? [m.batch] : []), ...(floor?.batches ?? []).filter((b) => b.id !== m.batch?.id && !b.final)];   // a Final batch never starts again
  // the tapped choice; until then (and if the list changes after a sync) the batch asked for, this machine's own, the one last run here, else the newest
  const [chosen, setBid] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const batch = choices.find((b) => b.id === chosen) ?? choices.find((b) => b.id === pick) ?? choices.find((b) => b.id === m.batch?.id)
    ?? choices.find((b) => b.last_cycle?.machine === m.code) ?? choices[0] ?? null;
  const bid = batch?.id ?? null;
  if (!choices.length) return (
    <div className="space-y-3 rounded-2xl bg-white p-5 shadow-sm">
      <h2 className="text-lg font-bold">No batch waiting</h2>
      <p className="text-sm text-slate-600">Make a batch in Batches first, then start it on {m.code}.</p>
      <Link href="/batches?make=1" className="flex h-12 items-center justify-center rounded-xl bg-slate-900 font-semibold text-white">Make a batch</Link>
    </div>);
  return (
    <div className="space-y-4">
      {choices.length > 1 && (
        <section className="rounded-2xl bg-white p-4 shadow-sm" aria-label="Pick batch">
          <div className="mb-2 flex items-center gap-2"><h2 className="flex-1 font-semibold">Which batch goes in {m.code}?</h2>
            {/* the list folds to the chosen batch so the start form is right below it, no scrolling past every batch (owner 12-12-2026) */}
            {!open && <button type="button" onClick={() => setOpen(true)} className="press flex h-9 shrink-0 items-center rounded-full bg-sky-500/10 px-3 text-sm font-medium text-sky-800">Change · {choices.length}</button>}</div>
          <div className="space-y-2">{(open ? choices : choices.filter((b) => b.id === bid)).map((b) => {
            const where = batchWhere(b);
            return (
              <label key={b.id} className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 ${bid === b.id ? 'border-slate-900 bg-slate-50 ring-1 ring-slate-900' : 'border-slate-200'}`}>
                <input type="radio" name="batch" className="h-5 w-5" checked={bid === b.id} onChange={() => { setBid(b.id); setOpen(false); }} onClick={() => setOpen(false)} aria-label={`Batch ${b.batch_no ?? 'new'}${b.ident_run ? ` · ${batchTitle(b, '', m.code)}` : ''}`} />
                <span className="min-w-0 flex-1"><span className="flex min-w-0 items-baseline gap-2">{batchTag(b, m.code) ? <><BatchName machine={m.code} run={batchTag(b, m.code)!.run} asTitle /><span className="shrink-0 text-xs text-slate-500">{b.batch_no}</span></>
                  : <span className="font-semibold">{b.batch_no ?? 'New batch (number on sync)'}</span>}</span>
                  <span className="block text-xs text-slate-500">Cycle {b.cycles_done + 1} · {b.total_pieces} pcs{b.last_cycle?.machine ? ` · last on ${b.last_cycle.machine}` : ''}
                    {b.cycles_done ? ` · ${where.text}` : ''}</span></span>
              </label>);
          })}</div>
        </section>)}
      {batch && batchWhere(batch).blocked
        ? <div className="rounded-2xl bg-amber-50 p-5 text-amber-900" role="alert"><p className="font-semibold">{batchTitle(batch)} cannot start yet</p><p className="mt-1 text-sm">{batchWhere(batch).blocked}</p>
            <Link href={`/batch?id=${batch.id}`} className="mt-3 flex h-12 items-center justify-center rounded-xl bg-white font-semibold text-amber-900 ring-1 ring-amber-300">Open batch</Link></div>
        : batch && <PreGrowth key={batch.id} m={m} batch={batch}>{(locked) => <StartForm m={m} batch={batch} done={done} locked={locked} />}</PreGrowth>}
    </div>);
}

/** Start methane (owner 19-12-2026): `locked` = the start time is the tap and cannot be typed (admin backlog mode unlocks it) */
function StartForm({ m: machine, batch, done, locked = false }: { m: Machine; batch: Batch; done: () => void; locked?: boolean }) {
  const m = { ...machine, batch };   // the form works on the picked batch
  const { person, boot } = useSession(); const { pieces } = useFloor();
  const cycleNo = nextCycleNo(batch);
  const fromPieces = cycleNo > 1 && batch.last_cycle?.output === 'pieces';   // last cycle came out as separate pieces: they go back in as they are
  const isChoc = cycleNo > 1 && !fromPieces; const regrow = cycleNo > 1;
  // the batch's run name never changes between cycles, only the cycle no. does (owner 21-12-2026; batch = machine + run name, 10-12-2026)
  const fixedRun = (cycleNo > 1 ? batch.last_cycle?.run_no : null) || firstRunNo(batch, m.code);
  const [runNo, setRunNo] = useState(fixedRun ?? suggestRunNo(m.code, m.runs_this_month));
  const runHead = runNo.includes('/') ? runNo.slice(0, runNo.lastIndexOf('/') + 1) : `${m.code}/`; const runTail = runNo.slice(runHead.length);
  const [start, setStart] = useState(toLocalInput(new Date()));
  const [late, setLate] = useState('Entered late'); const [remark, setRemark] = useState('');
  const [photos, setPhotos] = useState<PhotoRef[]>([]);
  // cycle 1 uses the plotting photo taken when the batch was made (owner 07-12-2026); later cycles take a new one
  const { made } = useBatchMade(cycleNo === 1 ? batch.id : null); const batchPhoto = cycleNo === 1 && !!made?.photo;
  const cont = cycleNo > 1 ? batch.continued ?? null : null;   // same-batch continuation (0131): its plotting photo, weight and heights are already in
  // after polish / laser separation if done; a faced chocolate (same height facing) starts every piece at the faced height (owner 07-12-2026),
  // also when the facing was received offline on this phone and the server copy does not have it yet
  const faced = isChoc && m.batch?.last_cycle?.chocolate?.faced ? Number(m.batch.last_cycle.chocolate.height) || null : null;
  const prev: Record<string, number | null> = faced ? Object.fromEntries((m.batch?.cells ?? []).map((c) => [String(c.cell_no), faced]))
    : m.batch?.now_heights ?? m.batch?.last_cycle?.final_heights ?? {};
  const [cid] = useState(() => uuid());   // one id for this start: tapping again after a dropped connection is the same cycle
  const [heights, setHeights] = useState<Record<string, string>>(() => Object.fromEntries((m.batch?.cells ?? []).map((c) =>
    [String(c.cell_no), String(regrow ? (prev[String(c.cell_no)] ?? c.start_height ?? '') : (c.start_height ?? ''))])));
  const [showH, setShowH] = useState(false); const [micro, setMicro] = useState('');
  // Hold / Add pcs before a re-growth (owner 02-12-2026): hold = defect / not suited, out of this run; add = a new piece in a free spot
  const [hold, setHold] = useState<Record<number, string>>({}); const [adds, setAdds] = useState<{ row: number; col: number; type: 'seed' | 'block'; p: PieceRow }[]>([]);
  const [askHold, setAskHold] = useState<number | null>(null); const [picking, setPicking] = useState<{ row: number; col: number } | null>(null); const [signing, setSigning] = useState(false); const [err, setErr] = useState<string | null>(null);
  if (!person) return null;
  const startDate = locked ? new Date() : fromLocalInput(start);
  const lateMin = (Date.now() - startDate.getTime()) / 60_000;
  const needsLate = lateMin > 15;
  // Main sheet: Initial Hg / SW (first cycle) or Re-growth Hg / R.SW — worked out, not typed
  const addKey = (a: { row: number; col: number }) => `a${a.row}-${a.col}`;
  const active = m.batch.cells.filter((c) => !hold[c.cell_no]);
  const hs = [...active.map((c) => heights[String(c.cell_no)]), ...adds.map((a) => heights[addKey(a)])].map(Number).filter((x) => x > 0);
  const avgH = hs.length ? hs.reduce((a, b) => a + b, 0) / hs.length : null;
  // deposition area of this run (owner 04-12-2026): held pieces leave, added pieces count; batch pieces count as square (no length stored)
  const dep = depositionArea([...active.map((c) => ({ width: c.start_width })), ...adds.map((a) => ({ length: a.p[4], width: a.p[5] }))], Number(m.batch.holder_size));
  const sw = cont ? Number(cont.weight) || null : fromPieces ? Number(m.batch.weight_now ?? m.batch.last_cycle?.output_weight ?? 0) || null : isChoc ? Number(m.batch.last_cycle?.chocolate?.weight ?? 0) || null : m.batch.cells.reduce((a, c) => a + Number(c.start_weight ?? 0), 0) || null;

  const go = () => {
    setErr(null);
    if (startDate.getTime() > Date.now() + 5 * 60_000) return setErr('Start time is in the future.');
    const lastEnd = batch.last_cycle?.end_at ? Date.parse(batch.last_cycle.end_at) : NaN;   // same rule as the server (0075)
    if (startDate.getTime() < lastEnd) return setErr(`Start time is before cycle ${batch.last_cycle?.cycle_no} of ${batchTitle(batch, 'this batch')} ended (${new Date(lastEnd).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}). Check the date, or the batch picked.`);
    if (!photos.length && !batchPhoto && !cont) return setErr('Take the plotting/layout photo first.');
    setSigning(true);
  };
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold">Start cycle {cycleNo} · {fromPieces ? 'separate pieces' : isChoc ? `chocolate ${m.batch.last_cycle?.chocolate?.chocolate_no ?? ''}` : 'batch'}</h2>
      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        {/* run name at the top, highlighted and filled in (owner 10-12-2026: "the batch always has the run name ... with the machine number");
            it was hidden under More details */}
        {/* picked, never typed (owner 12-12-2026: no spelling mistakes); cycle 1 keeps the batch's own name, set when the batch was made */}
        <div className="block rounded-xl bg-indigo-500/10 p-3 text-sm font-medium text-slate-800"><span className="flex min-w-0 items-center justify-between gap-2">Run name{runNo.trim() ? <BatchName machine={m.code} run={runNo.trim()} /> : null}</span>
          {fixedRun ? <span className="mt-1 block text-xs font-normal text-slate-600">{cycleNo > 1 ? 'The batch\'s run name stays the same every cycle.' : <>The batch&apos;s own name, set when it was made.</>}</span>
            : <><div className="mt-2"><RunPicker value={runTail} onChange={(v) => setRunNo(runHead + v)} fallback={suggestRunNo(m.code, m.runs_this_month).replace(/^.*\//, '')} /></div>
              <span className="mt-1 block text-xs font-normal text-slate-600">Run no. is this machine&apos;s count this month. Change it only if the count is wrong.</span></>}</div>
        {locked ? <p className="rounded-xl bg-emerald-500/10 px-3 py-2 text-sm text-emerald-900" aria-label="Start time"><b>Start time = the tap</b> · locked when the methane recipe starts; deposition hours count from here.</p>
          : <label className="block text-sm font-medium">Start time<input type="datetime-local" className={input} value={start} onChange={(e) => setStart(e.target.value)} /></label>}
        {needsLate && !locked && <label className="block text-sm font-medium text-amber-800">Entered {Math.round(lateMin)} min after start: reason
          <input className={input} value={late} onChange={(e) => setLate(e.target.value)} /></label>}
        <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700" aria-label="Pieces summary">
          <b>{active.length + adds.length} pcs</b> · avg height <b>{avgH != null ? `${avgH.toFixed(2)} mm` : '—'}</b> · <b>{sw != null ? `${sw.toFixed(2)} ct` : '—'}</b></p>
        {batchPhoto && !photos.length && <div className="flex items-center gap-3 rounded-xl bg-emerald-50 p-2 text-sm text-emerald-900" aria-label="Batch plotting photo">
          {made?.url && <PhotoView src={made.url} alt="Plotting photo of the batch" className="h-16 w-16" />}
          <span>Plotting photo taken when the batch was made{made?.made_by ? ` by ${made.made_by}` : ''}. Add a new one only if the layout changed.</span></div>}
        {cont && !photos.length && <p className="rounded-xl bg-emerald-50 p-2 text-sm text-emerald-900" aria-label="Continuation plotting photo">
          Same-batch continuation saved: plotting photo, {Number(cont.weight).toFixed(2)} ct and heights are in{cont.held ? ` (${cont.held} held)` : ''}.</p>}
        <PhotoInput label={batchPhoto || cont ? 'New plotting photo (optional)' : 'Plotting / layout photo'} kind="plotting" value={photos} onChange={setPhotos} required={!batchPhoto && !cont} />
        <details>
          <summary className="min-h-10 cursor-pointer text-sm font-medium text-slate-600">More details (microscope, remark)</summary>
          <div className="mt-2 space-y-3">
            <label className="block text-sm font-medium">Microscope checked by
              <select className={input} value={micro} onChange={(e) => setMicro(e.target.value)} aria-label="Microscope checked by">
                <option value="">—</option>{(boot?.people ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label className="block text-sm font-medium">Remark<input className={input} value={remark} onChange={(e) => setRemark(e.target.value)} /></label>
          </div>
        </details>
      </section>
      {regrow && (() => {
        const g = serverGridCells(Number(m.batch.seed_size), Number(m.batch.holder_size));   // a saved batch: its cells are in this grid
        return (
          <section className="rounded-2xl bg-white p-4 shadow-sm">
            <div className="mb-1 flex items-baseline justify-between"><h3 className="font-semibold">Pieces this run</h3>
              <span className="text-sm text-slate-600">Hold {Object.keys(hold).length} · Add {adds.length} · Run pcs <b>{active.length + adds.length}</b></span></div>
            <p className="mb-2 text-xs text-slate-500">Tap a piece to hold it (defect / not suited). Tap a free spot to add a piece.</p>
            <p className="text-center text-xs font-bold text-slate-600">(L) LOWER</p>
            <div className="mx-auto grid max-w-[420px] gap-0.5" style={{ gridTemplateColumns: `repeat(${g.n}, minmax(0, 1fr))` }} aria-label="Pieces this run">
              {Array.from({ length: g.n * g.n }, (_, k) => {
                const row = Math.floor(k / g.n) + 1, col = (k % g.n) + 1;
                if (!g.cells.some((x) => x.row === row && x.col === col)) return <div key={k} />;
                const c = m.batch!.cells.find((x) => x.row === row && x.col === col && !hold[x.cell_no]) ?? m.batch!.cells.find((x) => x.row === row && x.col === col);
                const a = adds.find((x) => x.row === row && x.col === col);
                if (a) return <button key={k} onClick={() => setAdds((s) => s.filter((x) => x !== a))} aria-label={`Added ${a.p[1]}`} className="aspect-square rounded bg-emerald-700 text-[10px] font-bold text-white">+</button>;
                if (c && !hold[c.cell_no]) return <button key={k} onClick={() => setAskHold(c.cell_no)} aria-label={`Cell ${c.cell_no}`} className="aspect-square rounded bg-sky-700 text-[10px] font-bold text-white">{c.cell_no}</button>;
                if (c && hold[c.cell_no]) return <button key={k} onClick={() => { setHold((h) => { const n = { ...h }; delete n[c.cell_no]; return n; }); }} aria-label={`Held cell ${c.cell_no}`}
                  className="aspect-square rounded bg-red-600 text-[10px] font-bold text-white">H{c.cell_no}</button>;
                return <button key={k} onClick={() => setPicking({ row, col })} aria-label={`Free r${row} c${col}`} className="aspect-square rounded border border-dashed border-slate-300 bg-white" />;
              })}
            </div>
            <p className="text-center text-xs font-bold text-slate-600">(F) FRONT</p>
            {(Object.keys(hold).length > 0 || adds.length > 0) && <ul className="mt-2 text-sm">
              {Object.entries(hold).map(([no, why]) => <li key={no} className="text-red-700">Hold cell {no} · {why}</li>)}
              {adds.map((a) => <li key={addKey(a)} className="text-emerald-700">Add {a.p[1]} · {a.p[6] ?? '—'} mm</li>)}</ul>}
            {(Object.keys(hold).length > 0 || adds.length > 0) && <p className="mt-2 rounded-xl bg-sky-50 px-3 py-2 text-sm text-sky-900 ring-1 ring-inset ring-sky-200" role="note">
              The pieces change, so this batch gets a <b>new batch number</b> when the cycle starts. {m.batch.batch_no ?? 'The old number'} stays in its history.</p>}
            <div className="mt-3"><DepositionBar dep={dep} diameter={Number(m.batch.holder_size)} approx source="holder" />
              {Object.keys(hold).length > 0 && <p className="-mt-1 text-xs text-amber-800">Pieces held back: fill the free spots with pieces of the same height (from Hold pieces or stock) to keep the area up.</p>}</div>
          </section>);
      })()}
      {askHold !== null && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/35 animate-[fadein_.2s_ease-out] sm:items-center" onClick={() => setAskHold(null)}>
          <div className="w-full max-w-sm glass-sheet sheet-up rounded-t-3xl p-5 pb-8 sm:rounded-3xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Hold piece">
            <h3 className="mb-3 text-lg font-bold">Hold cell {askHold}? Why</h3>
            <div className="grid grid-cols-2 gap-2">{['Defect', 'Not suited'].map((why) => (
              <button key={why} onClick={() => { setHold((h) => ({ ...h, [askHold]: why })); setAskHold(null); }} className="h-14 rounded-xl bg-red-600 font-semibold text-white">{why}</button>))}</div>
            <button onClick={() => setAskHold(null)} className="mt-2 h-12 w-full rounded-xl border border-slate-300">Cancel</button>
          </div>
        </div>)}
      {picking && <PiecePicker pieces={pieces} used={new Set(adds.map((a) => a.p[0]))} cellNo={Math.max(0, ...m.batch.cells.map((c) => c.cell_no)) + adds.length + 1} hMin="" hMax=""
        onClose={() => setPicking(null)} onPick={(type, p) => { setAdds((s) => [...s, { ...picking, type, p }]); setHeights((h) => ({ ...h, [addKey(picking)]: String(p[6] ?? '') })); setPicking(null); }} />}
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <button onClick={() => setShowH((s) => !s)} className="flex min-h-12 w-full items-center justify-between text-left text-sm font-medium">
          <span>Start heights per cell ({active.length + adds.length}) {regrow ? (batch.route?.steps.some((x) => x.dept === 'polish' && x.back_at) ? '· after polish' : '· from last cycle') : '· from loading'}</span><span>{showH ? '▲' : '▼'}</span></button>
        {showH && <div className="mt-2 grid grid-cols-3 gap-2">
          {/* read-only (owner 16-12-2026): stock, last final height, laser facing or polish height; the server works them out the same way */}
          {[...active.map((c) => [String(c.cell_no), `Cell ${c.cell_no}`]), ...adds.map((a) => [addKey(a), `New ${a.p[1]}`])].map(([k, l]) => (
            <div key={k} className="rounded-xl bg-slate-100 px-2 py-1.5" aria-label={`${l} start height`}><span className="block text-xs text-slate-600">{l}</span>
              <b className="tabular-nums text-slate-900">{Number(heights[k]) > 0 ? Number(heights[k]).toFixed(2) : '–'}</b> <span className="text-xs text-slate-600">mm</span></div>))}
        </div>}
      </section>
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <button onClick={go} className="h-14 w-full rounded-2xl bg-green-700 text-lg font-semibold text-white">{locked ? 'Start methane recipe' : 'Start cycle'} · sign with PIN</button>
      {signing && <SignOff title={`Start ${m.code} C${cycleNo}`} onCancel={() => setSigning(false)} onSigned={async () => {
        await act('cycle.start', { cycle_id: cid, machine_id: m.id, batch_id: m.batch!.id, start_at: (locked ? new Date() : startDate).toISOString(), run_no: runNo.trim() || null,
          late_start_reason: needsLate && !locked ? (late.trim() || 'Entered late') : null, remark: remark.trim() || null, photos, microscope_by: micro || null,
          hold: Object.entries(hold).map(([no, reason]) => ({ cell_no: Number(no), reason })),
          add: adds.map((a) => ({ row: a.row, col: a.col, piece_type: a.type, piece_id: a.p[0], piece_no: a.p[1], weight: a.p[3], width: a.p[5], start: a.p[6] })) }, person.id, new Date(),
          // the start label for the paper Main Sheet (owner 21-12-2026)
          { ask: 'Cycle started', next: [{ label: 'Print start label', href: `/labels/start?code=${encodeURIComponent(m.code)}` }] });   // start = stock height, for this phone's view; the server reads it from stock
        setBacklog(m.id, false); done();
      }} />}
    </div>
  );
}
