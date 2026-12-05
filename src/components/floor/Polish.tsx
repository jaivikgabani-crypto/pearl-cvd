'use client';
// Polish (owner 03/05-12-2026): done in-house, usually 1 side, sometimes 2. No weight is taken: the height before and after is recorded.
// Send = the batch's separate pieces (all, or picked) go to polish. Receive = height after polish per piece, one at a time; a piece can be held.
import { useState } from 'react';
import HeightEntry from '@/components/floor/HeightEntry';
import PhotoInput from '@/components/PhotoInput';
import { usePinGate } from '@/components/SignOff';
import { act, type Batch } from '@/lib/floor';
import { uuid } from '@/lib/outbox';
import type { PhotoRef } from '@/lib/photos';
import { useSession } from '@/lib/session';

const f2 = (v: number | null | undefined) => (v == null ? '—' : Number(v).toFixed(2));

export function PolishSend({ batch, done }: { batch: Batch; done: () => void }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate();
  const [sides, setSides] = useState<1 | 2>(1); const [notes, setNotes] = useState('');
  const [out, setOut] = useState<Set<number>>(new Set());   // pieces NOT sent (default: all go)
  const now = batch.now_heights ?? batch.last_cycle?.final_heights ?? {};
  const cells = [...batch.cells].sort((a, b) => a.cell_no - b.cell_no);
  const sent = cells.filter((c) => !out.has(c.cell_no));
  if (!person) return null;
  return (
    <div className="space-y-4">
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="mb-2 font-semibold">How many sides?</h2>
        <div className="grid grid-cols-2 gap-2">{([1, 2] as const).map((k) => (
          <button key={k} type="button" onClick={() => setSides(k)} aria-pressed={sides === k}
            className={`min-h-16 rounded-2xl border p-3 text-left ${sides === k ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white'}`}>
            <span className="block text-lg font-semibold">{k} side{k > 1 ? 's' : ''}</span><span className="text-xs opacity-80">{k === 1 ? 'usual' : 'top and bottom'}</span></button>))}</div>
      </section>
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <div className="mb-2 flex items-baseline justify-between"><h2 className="font-semibold">Pieces</h2><span className="text-sm text-slate-600">{sent.length} of {cells.length} go</span></div>
        <p className="mb-2 text-xs text-slate-500">All pieces go. Tap a piece to keep it back in the lab.</p>
        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">{cells.map((c) => {
          const go = !out.has(c.cell_no);
          return <button key={c.cell_no} type="button" aria-pressed={go} aria-label={`Piece ${c.cell_no} ${c.piece_no}${go ? ' goes' : ' stays'}`}
            onClick={() => setOut((s) => { const n = new Set(s); if (n.has(c.cell_no)) n.delete(c.cell_no); else n.add(c.cell_no); return n; })}
            className={`rounded-lg p-1.5 text-center text-xs ${go ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-400 line-through'}`}>
            <b className="block text-sm">{c.cell_no}</b><span className="tabular-nums">{f2(now[String(c.cell_no)])}</span></button>;
        })}</div>
      </section>
      <label className="block text-sm font-medium">Note (optional)
        <input value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" placeholder="e.g. given to Ramesh" /></label>
      <button disabled={!sent.length} onClick={() => gate(`Send ${batch.batch_no} to polish`, async () => {
        await act('polish.issue', { job_id: uuid(), batch_id: batch.id, sides, notes: notes.trim() || null, cells: out.size ? sent.map((c) => c.cell_no) : [] }, person.id);
        done();
      })} className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white disabled:opacity-40">Send {sent.length} pcs to polish · {sides} side{sides > 1 ? 's' : ''} · PIN</button>
      {pinEl}
    </div>);
}

export function PolishReceive({ batch, done }: { batch: Batch; done: () => void }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate();
  const job = batch.route?.polish_job;
  const [after, setAfter] = useState<Record<string, string>>({}); const [held, setHeld] = useState<Record<number, string>>({});
  const [photos, setPhotos] = useState<PhotoRef[]>([]); const [err, setErr] = useState<string | null>(null);
  if (!person || !job) return null;
  const byNo = new Map(batch.cells.map((c) => [c.cell_no, c]));
  const cells = job.cells.map((x, k) => byNo.get(x.cell_no) ?? { cell_no: x.cell_no, row: Math.floor(k / 6), col: k % 6 });
  const before = (n: number) => Number(job.cells.find((x) => x.cell_no === n)?.before ?? 0);
  const missing = job.cells.filter((x) => !held[x.cell_no] && !(Number(after[String(x.cell_no)]) > 0));
  const go = () => {
    setErr(null);
    if (missing.length) return setErr(`Enter the height after polish for piece ${missing.map((x) => x.cell_no).join(', ')}, or hold it.`);
    gate(`Receive ${batch.batch_no} from polish`, async () => {
      await act('polish.receive', { job_id: job.id, batch_id: batch.id, photos,
        rows: job.cells.map((x) => (held[x.cell_no] ? { cell_no: x.cell_no, hold: true, reason: held[x.cell_no] } : { cell_no: x.cell_no, after: Number(after[String(x.cell_no)]) })) }, person.id);
      done();
    });
  };
  return (
    <div className="space-y-4">
      <p className="rounded-2xl bg-white p-3 text-sm shadow-sm">{job.cells.length} pcs · {job.sides} side{job.sides > 1 ? 's' : ''} · sent {new Date(job.issued_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <HeightEntry cells={cells} start={before} values={after} label="piece" what="Height after polish"
          onChange={(n, v) => setAfter((s) => ({ ...s, [String(n)]: v }))}
          held={held} onHold={(n, r) => setHeld((s) => { const c = { ...s }; if (r) c[n] = r; else delete c[n]; return c; })} />
      </section>
      <PhotoInput label="Photos (optional)" kind="polish" value={photos} onChange={setPhotos} />
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <button onClick={go} className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white">Receive from polish · sign with PIN</button>
      {pinEl}
    </div>);
}
