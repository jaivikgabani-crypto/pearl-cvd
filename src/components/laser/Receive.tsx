'use client';
import { useRef, useState } from 'react';
import Num from '@/components/Num';
import PhotoInput from '@/components/PhotoInput';
import SignOff from '@/components/SignOff';
import { act } from '@/lib/floor';
import { bandFor, type Laser, type LaserInput, type LaserJob, lossText, parsePasted, photoNumber } from '@/lib/laser';
import { type PhotoRef, savePhoto } from '@/lib/photos';
import { useSession } from '@/lib/session';

type Dim = { weight: string; length: string; width: string; height: string };
const blank: Dim = { weight: '', length: '', width: '', height: '' };
const n = (v: string) => (v === '' ? null : Number(v));
const OP = { facing: 'Facing', pkt: 'Cutting / PKT' } as const;

export default function Receive({ job, laser, done }: { job: LaserJob; laser: Laser; done: () => void }) {
  const { person } = useSession();
  const [inputId, setInputId] = useState<string | null>(null); const [cancel, setCancel] = useState(''); const [askCancel, setAskCancel] = useState(false);
  const pending = job.inputs.filter((i) => i.status === 'pending');
  const sel = pending.find((i) => i.id === inputId);
  const { can } = useSession(); const isSup = !!person && can('laser.supervise'); const canRecv = can('laser.receive');
  return (
    <main className="mx-auto max-w-3xl space-y-3 p-3 sm:p-4">
      <div className="flex items-center gap-3">
        <button onClick={() => (sel ? setInputId(null) : done())} className="h-12 rounded-xl bg-white px-4 shadow-sm" aria-label="Back">←</button>
        <div><h1 className="text-lg font-bold">Receive {job.job_no ?? '(new job)'} · {OP[job.operation]}</h1>
          <p className="text-sm text-slate-600">{job.to}{job.outside ? ' (outside party)' : ''} · {pending.length} pending</p></div>
      </div>
      {!canRecv && <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">You can see this job but not receive it.</p>}
      {canRecv && job.operation === 'facing' && <Facing job={job} inputs={pending} done={done} />}
      {canRecv && job.operation === 'pkt' && !sel && (
        <ul className="space-y-2">{pending.map((i) => (
          <li key={i.id}><button onClick={() => setInputId(i.id)} className="flex min-h-16 w-full items-center justify-between rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-sm">
            <span><b>{i.code}</b> {i.piece_no}<span className="block text-xs text-slate-500">{i.piece_type === 'chocolate' ? `Chocolate → blocks · ${i.cells?.length ?? '?'} cells` : i.has_seed ? 'Block with seed → remove seed or cut' : i.has_seed === false ? 'Block → cut in 2 or slices' : 'Block'} · {i.weight} ct</span></span><span>→</span></button></li>))}</ul>)}
      {sel && sel.piece_type === 'chocolate' && <PktChocolate job={job} inp={sel} laser={laser} done={() => setInputId(null)} />}
      {sel && sel.piece_type === 'block' && <PktBlock job={job} inp={sel} laser={laser} done={() => setInputId(null)} />}
      {isSup && !sel && pending.length > 0 && (askCancel
        ? <div className="flex gap-2"><input className="h-12 flex-1 rounded-xl border border-red-300 px-3" placeholder="Why cancel?" value={cancel} onChange={(e) => setCancel(e.target.value)} />
            <button disabled={!cancel.trim()} className="h-12 rounded-xl bg-red-600 px-4 font-semibold text-white disabled:opacity-40"
              onClick={async () => { await act('laser.cancel', { job_id: job.id, reason: cancel.trim() }, person!.id); done(); }}>Cancel job</button></div>
        : <button onClick={() => setAskCancel(true)} className="h-12 w-full rounded-xl border border-red-300 text-red-700">Cancel pending pieces (supervisor)</button>)}
    </main>
  );
}

function Facing({ job, inputs, done }: { job: LaserJob; inputs: LaserInput[]; done: () => void }) {
  const { person } = useSession();
  const [rows, setRows] = useState<Record<string, Dim>>(() => Object.fromEntries(inputs.map((i) => [i.id, { ...blank, length: String(i.length ?? ''), width: String(i.width ?? '') }])));
  const [photos, setPhotos] = useState<PhotoRef[]>([]); const [signing, setSigning] = useState(false); const [err, setErr] = useState<string | null>(null);
  const filled = inputs.filter((i) => rows[i.id]?.weight);
  const inW = filled.reduce((s, i) => s + Number(i.weight ?? 0), 0), outW = filled.reduce((s, i) => s + Number(rows[i.id].weight), 0);
  const go = () => {
    setErr(null);
    if (!filled.length) return setErr('Enter the weight of at least one piece.');
    const grew = filled.find((i) => Number(rows[i.id].weight) > Number(i.weight ?? 0));
    if (grew) return setErr(`${grew.code ?? grew.piece_no}: weight cannot be more than issued (${grew.weight} ct).`);
    setSigning(true);
  };
  return (
    <div className="space-y-3">
      {inputs.map((i) => {
        const r = rows[i.id]; const lw = (n(r.length) ?? 0) > Number(i.length ?? 0) || (n(r.width) ?? 0) > Number(i.width ?? 0);
        return (
          <section key={i.id} className="rounded-2xl bg-white p-3 shadow-sm">
            <div className="mb-2 text-sm"><b>{i.code}</b> {i.piece_no} · issued {i.weight} ct · {i.length}×{i.width}×{i.height}</div>
            <div className="grid grid-cols-4 gap-2">
              {(['weight', 'length', 'width', 'height'] as const).map((k) => <Num key={k} label={k === 'weight' ? 'Ct' : k[0].toUpperCase()} value={r[k]} onChange={(v) => setRows((s) => ({ ...s, [i.id]: { ...s[i.id], [k]: v } }))} />)}
            </div>
            {r.weight && <p className={`mt-1 text-xs ${Number(r.weight) > Number(i.weight) ? 'font-semibold text-red-600' : 'text-slate-600'}`}>Loss {lossText(Number(i.weight), Number(r.weight))}{lw ? ' · L/W grew, please check' : ''}</p>}
          </section>);
      })}
      <PhotoInput label="Photos (optional)" kind="laser" value={photos} onChange={setPhotos} />
      <div className="rounded-2xl bg-slate-900 p-3 text-white">Total {outW.toFixed(3)} / {inW.toFixed(3)} ct · loss {lossText(inW, outW)}</div>
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <button onClick={go} className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white">Receive {filled.length} pcs · sign with PIN</button>
      {signing && <SignOff title="Receive facing" onCancel={() => setSigning(false)} onSigned={async () => {
        await act('laser.receive_facing', { job_id: job.id, photos, rows: filled.map((i) => ({ input_id: i.id, weight: Number(rows[i.id].weight), length: n(rows[i.id].length), width: n(rows[i.id].width), height: n(rows[i.id].height) })) }, person!.id);
        done();
      }} />}
    </div>
  );
}

type Row = Dim & { key: string; cell_no: number | null; kind: 'cell' | 'scrap'; scrap: boolean; photo: PhotoRef | null };

function PktChocolate({ job, inp, laser, done }: { job: LaserJob; inp: LaserInput; laser: Laser; done: () => void }) {
  const { person, boot } = useSession(); const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Row[]>(() => (inp.cells ?? []).map((c) => ({ ...blank, key: `c${c.cell_no}`, cell_no: c.cell_no, kind: 'cell', scrap: false, photo: null })));
  const [paste, setPaste] = useState(''); const [signing, setSigning] = useState(false); const [err, setErr] = useState<string | null>(null); const [info, setInfo] = useState<string | null>(null);
  if (!inp.cells) return <p className="rounded-2xl bg-amber-50 p-4 text-amber-900">This job was issued offline. Connect once to load the chocolate&apos;s grid cells, then receive.</p>;
  const cellOf = (no: number | null) => inp.cells!.find((c) => c.cell_no === no);
  const outW = rows.reduce((s, r) => s + (Number(r.weight) || 0), 0); const inW = Number(inp.weight ?? 0);
  const set = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const applyPaste = () => {
    const p = parsePasted(paste); const cellRows = rows.filter((r) => r.kind === 'cell');
    setRows((rs) => rs.map((r) => { const i = cellRows.indexOf(r); return i >= 0 && p[i] ? { ...r, ...p[i] } : r; }));
    setInfo(`${Math.min(p.length, cellRows.length)} rows filled in cell order.`); setPaste('');
  };
  const matchPhotos = async (files: File[]) => {
    let k = 0;
    for (const f of files) {
      const num = photoNumber(f.name, 'B'); const target = rows.find((r) => r.kind === 'cell' && r.cell_no === num);
      if (!target) continue;
      const ref = await savePhoto(f, boot?.site.code ?? 'SITE', `B (${num})`); set(target.key, { photo: ref }); k++;
    }
    setInfo(`${k} of ${files.length} photos matched by name B (n).`);
  };
  const go = () => {
    setErr(null);
    const missing = rows.find((r) => r.kind === 'cell' && !r.weight && !r.scrap);
    if (missing) return setErr(`Cell ${missing.cell_no}: enter Cts, or tick broken/scrap.`);
    if (outW > inW) return setErr(`Blocks weigh more than the chocolate (${outW.toFixed(3)} > ${inW} ct).`);
    setSigning(true);
  };
  return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-white p-3 text-sm shadow-sm"><b>{inp.code}</b> {inp.piece_no} · batch {inp.batch_no} · {inW} ct · {inp.cells.length} cells.
        <span className="block text-xs text-slate-500">Seed cell → new block {inp.batch_no}/Bn (next free number, given at sync). Block cell → the same block number comes back with its new size. Default WHITE · T2 · size from height.</span></div>
      <details className="rounded-2xl bg-white p-3 shadow-sm"><summary className="min-h-10 cursor-pointer text-sm font-medium">Fast entry: paste from Excel / match photos</summary>
        <textarea className="mt-2 w-full rounded-xl border border-slate-300 p-2 font-mono text-sm" rows={4} placeholder={'Cts\tL\tW\tH  (one row per cell, in cell order)'} value={paste} onChange={(e) => setPaste(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          <button className="h-11 rounded-xl border border-slate-300 px-4" onClick={applyPaste}>Fill rows</button>
          <button className="h-11 rounded-xl border border-slate-300 px-4" onClick={() => fileRef.current?.click()}>Match photos B (1), B (2)…</button>
          <a className="flex h-11 items-center rounded-xl border border-slate-300 px-4" download={`${inp.piece_no}_template.csv`}
             href={`data:text/csv;charset=utf-8,${encodeURIComponent('cell,piece,cts,L,W,H\n' + inp.cells.map((c) => `${c.cell_no},${c.piece_no},,,,`).join('\n'))}`}>Template</a>
        </div>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { void matchPhotos(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
      </details>
      {info && <p className="text-sm text-emerald-700" role="status">{info}</p>}
      <div className="space-y-2">
        {rows.map((r) => {
          const c = cellOf(r.cell_no); const band = bandFor(n(r.height), laser.bands);
          return (
            <section key={r.key} className={`rounded-2xl border p-2 ${r.scrap || r.kind === 'scrap' ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-white'}`}>
              <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                <span>{r.kind === 'scrap' ? <b>Broken bit</b> : <><b>Cell {r.cell_no}</b> · {c?.piece_type === 'seed' ? <>seed {c.piece_no} → <b>new block</b></> : <>block <b>{c?.piece_no}</b></>}</>}</span>
                <span className="flex items-center gap-2">
                  {r.photo && <span className="text-xs text-emerald-700">📷 {r.photo.kind}</span>}
                  {r.kind === 'cell' && <label className="flex items-center gap-1 text-xs"><input type="checkbox" className="h-5 w-5" checked={r.scrap} onChange={(e) => set(r.key, { scrap: e.target.checked })} />broken</label>}
                  {r.kind === 'scrap' && <button className="h-9 px-2 text-red-600" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} aria-label="Remove row">✕</button>}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {(['weight', 'length', 'width', 'height'] as const).map((k) => <Num key={k} label={k === 'weight' ? 'Cts' : k[0].toUpperCase()} value={r[k]} onChange={(v) => set(r.key, { [k]: v })} />)}
              </div>
              {band && !r.scrap && r.kind === 'cell' && <p className="mt-1 text-xs text-slate-500">Size {band.label}</p>}
            </section>);
        })}
      </div>
      <button className="h-11 w-full rounded-xl border border-dashed border-slate-400" onClick={() => setRows((rs) => [...rs, { ...blank, key: `s${Date.now()}`, cell_no: null, kind: 'scrap', scrap: true, photo: null }])}>+ Broken bit / extra row</button>
      <div className="rounded-2xl bg-slate-900 p-3 text-white">Blocks {outW.toFixed(3)} ct / chocolate {inW} ct · laser loss {lossText(inW, outW)}</div>
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <button onClick={go} className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white">Save blocks · sign with PIN</button>
      {signing && <SignOff title={`Receive ${inp.code ?? inp.piece_no}`} onCancel={() => setSigning(false)} onSigned={async () => {
        const out = rows.filter((r) => r.weight);
        await act('laser.receive_pkt_chocolate', { job_id: job.id, input_id: inp.id,
          photos: out.filter((r) => r.photo).map((r) => r.photo),
          rows: out.map((r) => ({ cell_no: r.cell_no, kind: r.kind === 'scrap' || r.scrap ? 'scrap' : 'cell', weight: Number(r.weight), length: n(r.length), width: n(r.width), height: n(r.height),
            photo_id: r.photo?.id ?? null })) }, person!.id);
        done();
      }} />}
    </div>
  );
}

type Piece = Dim & { photos: PhotoRef[] };
const PARTS = [2, 3, 4, 5, 6];

/** PKT of a block (owner 02-12-2026): choose Remove seed or how many parts, then enter the pieces ONE AT A TIME, each with its own photo, then review. */
function PktBlock({ job, inp, laser, done }: { job: LaserJob; inp: LaserInput; laser: Laser; done: () => void }) {
  const { person } = useSession();
  const lw: Piece = { ...blank, length: String(inp.length ?? ''), width: String(inp.width ?? ''), photos: [] };
  const seedLw: Piece = inp.seed ? { ...blank, length: String(inp.seed.length ?? ''), width: String(inp.seed.width ?? ''), photos: [] } : lw;
  const [mode, setMode] = useState<'seed_removal' | 'slice' | null>(null);
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [step, setStep] = useState<number | 'choose' | 'review'>('choose');
  const [signing, setSigning] = useState(false); const [err, setErr] = useState<string | null>(null);
  const inW = Number(inp.weight ?? 0), outW = pieces.reduce((s, d) => s + (Number(d.weight) || 0), 0);
  const name = (i: number) => (i === 0 ? `Block ${inp.piece_no}` : mode === 'seed_removal' ? `Seed ${inp.seed?.seed_no ?? ''}` : `New slice ${i}`);
  const sub = (i: number) => (i === 0 ? 'keeps its number' : mode === 'seed_removal' ? 'same seed number · back to seeds for the next run' : `new block ${inp.piece_no}/n (number given at sync)`);
  const photoKind = (i: number) => (mode === 'seed_removal' && i === 1 ? 'S (1)' : `B (${i + 1})`);
  const choose = (m: 'seed_removal' | 'slice', parts: number) => {
    setMode(m); setErr(null);
    setPieces((old) => Array.from({ length: parts }, (_, i) => (m === mode && old[i]) || (m === 'seed_removal' && i === 1 ? seedLw : lw)));
    if (m === 'seed_removal') setStep(0);
  };
  const patch = (i: number, p: Partial<Piece>) => setPieces((s) => s.map((d, j) => (j === i ? { ...d, ...p } : d)));
  const next = (i: number) => {
    setErr(null);
    if (!pieces[i].weight || Number(pieces[i].weight) <= 0) return setErr(`Enter the Cts of ${name(i)}.`);
    if (outW > inW) return setErr(`Pieces so far weigh ${outW.toFixed(3)} ct, more than the block (${inW} ct).`);
    setStep(i < pieces.length - 1 ? i + 1 : 'review');
  };

  if (step === 'choose') return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-white p-3 text-sm shadow-sm"><b>{inp.code}</b> {inp.piece_no} · {inW} ct · {inp.length}×{inp.width}×{inp.height}
        {inp.seed && <span className="block text-xs text-slate-500">Grew on mother seed <b>{inp.seed.seed_no}</b> ({inp.seed.weight} ct)</span>}</div>
      <p className="font-semibold">What was done?</p>
      <button disabled={inp.has_seed === false} onClick={() => choose('seed_removal', 2)}
        className="min-h-16 w-full rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-sm disabled:opacity-30">
        <span className="block font-semibold">Remove seed</span><span className="text-xs text-slate-500">Mother seed comes off · block + seed</span></button>
      {inp.has_seed === false && <p className="text-xs text-slate-500">No mother seed is attached to this block any more, so it can only be cut.</p>}
      <section className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <span className="block font-semibold">Cut into parts</span><span className="text-xs text-slate-500">How many pieces in total (the block + new slices)?</span>
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Number of parts">
          {PARTS.map((k) => <button key={k} onClick={() => choose('slice', k)} aria-pressed={mode === 'slice' && pieces.length === k}
            className={`h-14 min-w-14 rounded-2xl px-3 text-lg font-bold ${mode === 'slice' && pieces.length === k ? 'bg-slate-900 text-white' : 'bg-slate-100'}`}>{k}<span className="sr-only"> parts</span></button>)}
          <button onClick={() => choose('slice', Math.max(7, (mode === 'slice' ? pieces.length : 6) + 1))} className="h-14 rounded-2xl bg-slate-100 px-4 font-semibold">More…</button>
        </div>
        {mode === 'slice' && <button onClick={() => setStep(0)} className="mt-3 h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white">Enter {pieces.length} pieces →</button>}
      </section>
    </div>);

  const strip = (
    <div className="flex gap-1.5 overflow-x-auto pb-1" aria-label="Pieces">
      {pieces.map((d, i) => (
        <button key={i} onClick={() => (d.weight || i === step ? setStep(i) : undefined)} aria-current={step === i}
          className={`h-10 shrink-0 rounded-full px-3 text-sm font-semibold ${step === i ? 'bg-slate-900 text-white' : d.weight ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-400'}`}>
          {d.weight ? '✓ ' : ''}{i + 1}{d.photos.length ? ' 📷' : ''}</button>))}
      <button onClick={() => (pieces.every((d) => d.weight) ? setStep('review') : undefined)}
        className={`h-10 shrink-0 rounded-full px-3 text-sm font-semibold ${step === 'review' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-400'}`}>Review</button>
    </div>);

  if (typeof step === 'number') {
    const d = pieces[step]; const band = bandFor(n(d.height), laser.bands);
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between text-sm"><button onClick={() => setStep('choose')} className="font-medium text-slate-600 underline">{mode === 'seed_removal' ? 'Remove seed' : `${pieces.length} parts`} · change</button>
          <span className="text-slate-500">{inp.piece_no} · {inW} ct</span></div>
        {strip}
        <section className={`rounded-2xl bg-white p-4 shadow-sm ${mode === 'seed_removal' && step === 1 ? 'border-2 border-emerald-200' : ''}`}>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Piece {step + 1} of {pieces.length}</p>
          <h2 className="text-xl font-bold">{name(step)}</h2>
          <p className={`mb-3 text-sm ${mode === 'seed_removal' && step === 1 ? 'text-emerald-700' : 'text-slate-500'}`}>{sub(step)}</p>
          <div className="grid grid-cols-2 gap-2">
            <Num label="Cts" value={d.weight} onChange={(v) => patch(step, { weight: v })} className="col-span-2" />
            {(['length', 'width', 'height'] as const).map((k) => <Num key={k} label={k[0].toUpperCase() + k.slice(1) + ' mm'} value={d[k]} onChange={(v) => patch(step, { [k]: v })} className={k === 'height' ? 'col-span-2' : ''} />)}
          </div>
          {band && <p className="mt-1 text-xs text-slate-500">Size {band.label}{step > 0 ? ' · WHITE · T2' : ''}</p>}
          <div className="mt-3"><PhotoInput label={`Photo of ${name(step)}`} kind={photoKind(step)} value={d.photos} onChange={(v) => patch(step, { photos: v })} /></div>
        </section>
        <p className="text-sm text-slate-600">So far {outW.toFixed(3)} of {inW} ct</p>
        {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
        <div className="flex gap-2">
          {step > 0 && <button onClick={() => { setErr(null); setStep(step - 1); }} className="h-14 rounded-2xl border border-slate-300 bg-white px-5 font-semibold">←</button>}
          <button onClick={() => next(step)} className="h-14 flex-1 rounded-2xl bg-slate-900 text-lg font-semibold text-white">{step < pieces.length - 1 ? `Next: ${name(step + 1)} →` : 'Review →'}</button>
        </div>
      </div>);
  }

  return (
    <div className="space-y-3">
      {strip}
      <ul className="divide-y divide-slate-100 rounded-2xl bg-white shadow-sm">
        {pieces.map((d, i) => (
          <li key={i}><button onClick={() => setStep(i)} className="flex min-h-16 w-full items-center justify-between gap-2 px-3 py-2 text-left">
            <span><b>{name(i)}</b><span className="block text-xs text-slate-500">{d.length || '—'}×{d.width || '—'}×{d.height || '—'} mm · {d.photos.length ? `📷 ${d.photos.length}` : <span className="text-amber-700">no photo</span>}</span></span>
            <span className="text-lg font-bold tabular-nums">{d.weight} <span className="text-sm font-normal text-slate-500">ct</span></span></button></li>))}
      </ul>
      <div className="rounded-2xl bg-slate-900 p-3 text-white">{pieces.length} pcs · out {outW.toFixed(3)} / in {inW} ct · loss {lossText(inW, outW)}</div>
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <button onClick={() => { if (outW > inW) return setErr(`Output (${outW.toFixed(3)}) is more than the block (${inW} ct).`); setSigning(true); }}
        className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white">Save · sign with PIN</button>
      {signing && <SignOff title={`Receive ${inp.code ?? inp.piece_no}`} onCancel={() => setSigning(false)} onSigned={async () => {
        const dimOf = (d: Piece) => ({ weight: Number(d.weight), length: n(d.length), width: n(d.width), height: n(d.height), photo_id: d.photos[0]?.id ?? null });
        await act('laser.receive_pkt_block', { job_id: job.id, input_id: inp.id, mode, photos: pieces.flatMap((d) => d.photos), main: dimOf(pieces[0]),
          ...(mode === 'seed_removal' ? { other: dimOf(pieces[1]) } : { slices: pieces.slice(1).map(dimOf) }) }, person!.id);
        done();
      }} />}
    </div>
  );
}
