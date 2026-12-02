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

type Mode = 'seed_removal' | 'two' | 'many';
const MODES: { k: Mode; title: string; sub: string }[] = [
  { k: 'seed_removal', title: 'Remove seed', sub: 'Mother seed comes off' },
  { k: 'two', title: 'Cut in 2', sub: 'Block + 1 new block' },
  { k: 'many', title: 'Many slices', sub: 'Block + several new' }];

/** PKT of a block (owner 02-12-2026): remove the mother seed (same seed number, reusable), or cut into 2 blocks / several slices. */
function PktBlock({ job, inp, laser, done }: { job: LaserJob; inp: LaserInput; laser: Laser; done: () => void }) {
  const { person } = useSession();
  const lw = { ...blank, length: String(inp.length ?? ''), width: String(inp.width ?? '') };
  const [mode, setMode] = useState<Mode | null>(inp.has_seed ? 'seed_removal' : inp.has_seed === false ? 'two' : null);
  const [main, setMain] = useState<Dim>(lw);
  const [seed, setSeed] = useState<Dim>(() => inp.seed ? { ...blank, length: String(inp.seed.length ?? ''), width: String(inp.seed.width ?? '') } : lw);
  const [slices, setSlices] = useState<Dim[]>([lw, lw]);
  const [pMain, setPMain] = useState<PhotoRef[]>([]); const [pOther, setPOther] = useState<PhotoRef[]>([]);
  const [signing, setSigning] = useState(false); const [err, setErr] = useState<string | null>(null);
  const kids = mode === 'two' ? slices.slice(0, 1) : mode === 'many' ? slices : [];
  const others = mode === 'seed_removal' ? [seed] : kids;
  const inW = Number(inp.weight ?? 0), outW = (Number(main.weight) || 0) + others.reduce((s, d) => s + (Number(d.weight) || 0), 0);
  const setKid = (i: number, k: keyof Dim, v: string) => setSlices((s) => s.map((d, j) => (j === i ? { ...d, [k]: v } : d)));
  const go = () => {
    setErr(null);
    if (!mode) return setErr('Choose: remove seed, cut in 2 or many slices.');
    if (!main.weight) return setErr(`Enter the weight of block ${inp.piece_no}.`);
    const miss = others.findIndex((d) => !d.weight);
    if (miss >= 0) return setErr(mode === 'seed_removal' ? 'Enter the seed weight.' : `Enter the weight of new slice ${miss + 1}.`);
    if (outW > inW) return setErr(`Output (${outW.toFixed(3)}) is more than the block (${inW} ct).`);
    setSigning(true);
  };
  const dims = (d: Dim, set: (k: keyof Dim, v: string) => void) => (
    <><div className="grid grid-cols-4 gap-1.5">{(['weight', 'length', 'width', 'height'] as const).map((k) => <Num key={k} label={k === 'weight' ? 'Cts' : k[0].toUpperCase()} value={d[k]} onChange={(v) => set(k, v)} />)}</div>
      {bandFor(n(d.height), laser.bands) && <p className="mt-1 text-xs text-slate-500">Size {bandFor(n(d.height), laser.bands)!.label}</p>}</>);
  return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-white p-3 text-sm shadow-sm"><b>{inp.code}</b> {inp.piece_no} · {inW} ct · {inp.length}×{inp.width}×{inp.height}
        {inp.seed && <span className="block text-xs text-slate-500">Grew on mother seed <b>{inp.seed.seed_no}</b> ({inp.seed.weight} ct)</span>}</div>
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="What was done">
        {MODES.map((o) => (
          <button key={o.k} disabled={o.k === 'seed_removal' && inp.has_seed === false} onClick={() => setMode(o.k)} aria-pressed={mode === o.k}
            className={`min-h-16 rounded-2xl border p-2 text-left disabled:opacity-30 ${mode === o.k ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white'}`}>
            <span className="block font-semibold">{o.title}</span><span className="text-[11px] opacity-75">{o.sub}</span></button>))}
      </div>
      {inp.has_seed === false && <p className="text-xs text-slate-500">No mother seed is attached to this block any more, so it can only be cut.</p>}
      <section className="rounded-2xl bg-white p-3 shadow-sm">
        <div className="mb-1 text-sm font-semibold">Block {inp.piece_no} <span className="font-normal text-slate-500">keeps its number</span></div>
        {dims(main, (k, v) => setMain((s) => ({ ...s, [k]: v })))}
        <div className="mt-2"><PhotoInput label="Photo B" kind="B (1)" value={pMain} onChange={setPMain} /></div>
      </section>
      {mode === 'seed_removal' && <section className="rounded-2xl border-2 border-emerald-200 bg-white p-3 shadow-sm">
        <div className="mb-1 text-sm font-semibold">Seed {inp.seed?.seed_no ?? ''} <span className="font-normal text-emerald-700">same number · back to seeds for the next run</span></div>
        {dims(seed, (k, v) => setSeed((s) => ({ ...s, [k]: v })))}
        <div className="mt-2"><PhotoInput label="Photo S" kind="S (1)" value={pOther} onChange={setPOther} /></div>
      </section>}
      {kids.map((d, i) => (
        <section key={i} className="rounded-2xl bg-white p-3 shadow-sm">
          <div className="mb-1 flex items-center justify-between text-sm"><span className="font-semibold">New slice {i + 1} <span className="font-normal text-slate-500">→ {inp.piece_no}/n · WHITE · T2</span></span>
            {mode === 'many' && slices.length > 2 && <button className="h-9 px-2 text-red-600" aria-label={`Remove slice ${i + 1}`} onClick={() => setSlices((s) => s.filter((_, j) => j !== i))}>✕</button>}</div>
          {dims(d, (k, v) => setKid(i, k, v))}
        </section>))}
      {mode === 'many' && <button className="h-11 w-full rounded-xl border border-dashed border-slate-400" onClick={() => setSlices((s) => [...s, lw])}>+ Add slice</button>}
      {mode && mode !== 'seed_removal' && <p className="text-xs text-slate-500">New slices get the next free numbers {inp.piece_no}/1, /2… when the phone syncs.</p>}
      {mode === 'many' && <div className="mt-1"><PhotoInput label="Photos of slices" kind="B (2)" value={pOther} onChange={setPOther} /></div>}
      {mode === 'two' && <div className="mt-1"><PhotoInput label="Photo of new block" kind="B (2)" value={pOther} onChange={setPOther} /></div>}
      <div className="rounded-2xl bg-slate-900 p-3 text-white">{1 + others.length} pcs · out {outW.toFixed(3)} / in {inW} ct · loss {lossText(inW, outW)}</div>
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <button onClick={go} className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white">Save · sign with PIN</button>
      {signing && <SignOff title={`Receive ${inp.code ?? inp.piece_no}`} onCancel={() => setSigning(false)} onSigned={async () => {
        const dimOf = (d: Dim, photo?: PhotoRef) => ({ weight: Number(d.weight), length: n(d.length), width: n(d.width), height: n(d.height), photo_id: photo?.id ?? null });
        await act('laser.receive_pkt_block', { job_id: job.id, input_id: inp.id, mode: mode === 'seed_removal' ? 'seed_removal' : 'slice', photos: [...pMain, ...pOther],
          main: dimOf(main, pMain[0]),
          ...(mode === 'seed_removal' ? { other: dimOf(seed, pOther[0]) } : { slices: kids.map((d, i) => dimOf(d, mode === 'two' && i === 0 ? pOther[0] : undefined)) }) }, person!.id);
        done();
      }} />}
    </div>
  );
}
