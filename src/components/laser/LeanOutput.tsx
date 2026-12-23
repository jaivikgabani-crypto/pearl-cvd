'use client';
// Lean laser receive (owner 19-12-2026, PR #3): no L × W, no carat or photo per piece. Per split (A / B / HOLD / REJECT): piece count,
// combined weight (ct) and one group photo. Per-piece heights only for Same Ht Facing: Pre-Facing H (from issue), Target Face H
// (default = average of all pieces, editable), Post-Facing H, loss = Pre − Post. Split → Polish (1 tap, inherits count, ct, heights), → Lab, Hold or Reject.
import { useState } from 'react';
import Num from '@/components/Num';
import PhotoInput from '@/components/PhotoInput';
import { TwoSignOff } from '@/components/SignOff';
import { act } from '@/lib/floor';
import type { LaserInput, LaserJob } from '@/lib/laser';
import { lossText } from '@/lib/laser';
import { uuid } from '@/lib/outbox';
import type { PhotoRef } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { onlyOne, staffFor } from '@/lib/staff';

type Dest = 'polish' | 'lab' | 'hold' | 'reject';
interface Split { id: string; split: string; count: string; weight: string; dest: Dest; photos: PhotoRef[]; pre: string[]; post: string[]; target: string; note: string }
const DESTS: [Dest, string][] = [['polish', '→ Polish'], ['lab', '→ Lab'], ['hold', 'Hold'], ['reject', 'Reject']];
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const num = (v: string) => (v.trim() === '' ? null : Number(v));

export default function LeanOutput({ job, inp, done }: { job: LaserJob; inp: LaserInput; done: () => void }) {
  const { person, boot } = useSession();
  const facing = !!job.processes?.includes('Same Ht Facing'); const slicing = !!job.processes?.includes('Slice');
  // Pre-Facing H auto-filled from what was issued (the chocolate's cells, else the piece's own height)
  const preFill = (inp.cells ?? []).map((c) => (c.height != null ? String(c.height) : ''));
  const first = (letter: string, dest: Dest): Split => ({ id: uuid(), split: letter, count: preFill.length ? String(preFill.length) : '1', weight: '', dest, photos: [],
    pre: preFill.length ? preFill : [inp.height != null ? String(inp.height) : ''], post: [], target: '', note: '' });
  const [splits, setSplits] = useState<Split[]>(() => [first('A', facing ? 'polish' : 'lab')]);
  const [polishPick, setPolishTo] = useState<string | null>(null); const [reason, setReason] = useState(''); const [sliced, setSliced] = useState<PhotoRef[]>([]);
  const [err, setErr] = useState<string | null>(null); const [signing, setSigning] = useState(false);
  const polishers = staffFor(boot, ['polish']); const polishTo = polishPick ?? onlyOne(polishers);   // the whole site's polish people, whatever phone this is (0149)
  const plainAdmin = person?.role === 'admin' && !boot?.people.find((p) => p.id === person.personId)?.owner;
  const set = (k: number, patch: Partial<Split>) => setSplits((s) => s.map((x, i) => (i === k ? { ...x, ...patch } : x)));
  const total = splits.reduce((a, s) => a + (Number(s.weight) || 0), 0);
  const nextLetter = () => String.fromCharCode(65 + splits.filter((s) => /^[A-Z]$/.test(s.split)).length);
  const heightsOf = (s: Split) => Array.from({ length: Number(s.count) || 0 }, (_, k) => ({ pre: num(s.pre[k] ?? ''), target: num(s.target) ?? avg(s.pre.slice(0, Number(s.count)).map(Number).filter((x) => x > 0)), post: num(s.post[k] ?? '') }));

  const go = () => {
    setErr(null);
    for (const s of splits) {
      if (!(Number(s.count) > 0)) return setErr(`Split ${s.split}: enter the piece count.`);
      if (!(Number(s.weight) > 0)) return setErr(`Split ${s.split}: enter the combined weight (ct).`);
      if (!s.photos.length && (s.dest === 'polish' || s.dest === 'lab')) return setErr(`Split ${s.split}: take the group photo.`);
      if (facing && (s.dest === 'polish' || s.dest === 'lab')) {
        const hs = heightsOf(s); const miss = hs.findIndex((h) => !(Number(h.post) > 0));
        if (miss >= 0) return setErr(`Split ${s.split}: enter the post-facing height of piece ${miss + 1}.`);
        const up = hs.findIndex((h) => h.pre != null && h.post != null && h.post > h.pre);
        if (up >= 0) return setErr(`Split ${s.split}, piece ${up + 1}: post-facing height is more than before. The laser cannot add height.`);
      }
    }
    if (inp.weight != null && total > Number(inp.weight)) return setErr(`Total ${total.toFixed(3)} ct is more than issued (${inp.weight} ct).`);
    if (slicing && !sliced.length) return setErr('Slicing: take the photo of the sliced pieces.');
    if (splits.some((s) => s.dest === 'polish') && !facing && !(plainAdmin && reason.trim())) return setErr('Only faced pieces go to polish. An admin can override with a reason.');
    setSigning(true);
  };
  const save = async (ret: { id: string } | null) => {
    await act('laser.output', { job_id: job.id, input_id: inp.id, returned_by: ret?.id ?? null, override_reason: reason.trim() || null,
      photos: [...splits.flatMap((s) => s.photos.map((p) => ({ ...p, kind: `laser_${s.split.toLowerCase()}` }))), ...sliced.map((p) => ({ ...p, kind: 'laser_sliced' }))],
      splits: splits.map((s) => ({ id: s.id, split: s.split, piece_count: Number(s.count), weight: Number(s.weight), dest: s.dest, note: s.note.trim() || null,
        polish_to: s.dest === 'polish' ? polishTo || null : null, heights: facing && (s.dest === 'polish' || s.dest === 'lab') ? heightsOf(s) : [] })) }, person!.id);
    done();
  };

  return (
    <div className="space-y-4" data-kb-context={`${job.job_no ?? 'Laser'} · ${inp.code ?? inp.piece_no}`}>
      <div className="rounded-2xl bg-white p-3 text-sm shadow-sm"><b>{inp.code}</b> {inp.piece_no} · issued {inp.weight ?? '—'} ct{inp.cells?.length ? ` · ${inp.cells.length} pcs` : ''}
        <span className="block text-xs text-slate-500">Quick receive: count + combined ct + one group photo per split{facing ? ' · heights per piece (Facing)' : ''}</span></div>
      {splits.map((s, k) => {
        const hs = facing ? heightsOf(s) : []; const loss = hs.filter((h) => h.pre != null && h.post != null).map((h) => h.pre! - h.post!);
        return (
          <section key={s.id} className="space-y-3 rounded-2xl bg-white p-4 shadow-sm" aria-label={`Split ${s.split}`}>
            <div className="flex items-center justify-between"><h3 className="font-semibold">Split {s.split}</h3>
              {k > 0 && <button type="button" className="h-10 px-2 text-sm text-red-600" onClick={() => setSplits((x) => x.filter((_, i) => i !== k))}>Remove</button>}</div>
            <div className="flex flex-wrap gap-2" role="group" aria-label={`Split ${s.split} goes to`}>{DESTS.map(([d, l]) => (
              <button key={d} type="button" aria-pressed={s.dest === d} onClick={() => set(k, { dest: d, split: d === 'hold' ? 'HOLD' : d === 'reject' ? 'REJECT' : /^[A-Z]$/.test(s.split) ? s.split : nextLetter() })}
                className={`h-11 rounded-xl px-3 font-semibold ${s.dest === d ? 'bg-sky-700 text-white' : 'border border-slate-200 bg-white'}`}>{l}</button>))}</div>
            <div className="grid grid-cols-2 gap-3">
              <Num label="Piece count" value={s.count} onChange={(v) => set(k, { count: v })} ariaLabel={`Split ${s.split} piece count`} />
              <Num label="Combined weight" unit="ct" value={s.weight} onChange={(v) => set(k, { weight: v })} ariaLabel={`Split ${s.split} combined weight (ct)`} />
            </div>
            {(s.dest === 'hold' || s.dest === 'reject') && <input className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3" placeholder="Why? (crack, black spot…)" aria-label={`Split ${s.split} reason`}
              value={s.note} onChange={(e) => set(k, { note: e.target.value })} />}
            <PhotoInput label="Group photo" kind="laser" value={s.photos} onChange={(v) => set(k, { photos: v })} required={s.dest === 'polish' || s.dest === 'lab'} compact />
            {facing && (s.dest === 'polish' || s.dest === 'lab') && (
              <div className="space-y-2" aria-label={`Split ${s.split} heights`}>
                <Num label={`Target face H (default = average ${avg(s.pre.slice(0, Number(s.count)).map(Number).filter((x) => x > 0))?.toFixed(2) ?? '—'})`} unit="mm" value={s.target} onChange={(v) => set(k, { target: v })} />
                <div className="grid grid-cols-[2.5rem_1fr_1fr_4rem] items-end gap-2 text-xs font-medium text-slate-600"><span>Pc</span><span>Pre-facing H</span><span>Post-facing H</span><span>Loss</span></div>
                {hs.map((h, i) => (
                  <div key={i} className="grid grid-cols-[2.5rem_1fr_1fr_4rem] items-center gap-2">
                    <span className="text-sm font-semibold">{i + 1}</span>
                    <Num label="" ariaLabel={`Piece ${i + 1} pre-facing height (mm)`} value={s.pre[i] ?? ''} onChange={(v) => set(k, { pre: Object.assign([...s.pre], { [i]: v }) })} />
                    <Num label="" ariaLabel={`Piece ${i + 1} post-facing height (mm)`} value={s.post[i] ?? ''} onChange={(v) => set(k, { post: Object.assign([...s.post], { [i]: v }) })} />
                    <span className={`text-sm tabular-nums ${h.pre != null && h.post != null && h.post > h.pre ? 'font-semibold text-red-600' : 'text-slate-600'}`}>{h.pre != null && h.post != null ? (h.pre - h.post).toFixed(3) : '—'}</span>
                  </div>))}
                {loss.length > 0 && <p className="text-xs text-slate-600">Average Pre − Post: {avg(loss)!.toFixed(3)} mm · black carbon removal is checked in the lab or at polish.</p>}
              </div>)}
          </section>);
      })}
      <button type="button" className="h-12 w-full rounded-xl border border-dashed border-slate-300 font-semibold text-slate-700" onClick={() => setSplits((x) => [...x, { ...first(nextLetter(), 'lab'), count: '', pre: [] }])}>+ Add a split (B, Hold, Reject)</button>
      {slicing && <PhotoInput label="Sliced pieces photo" kind="laser" value={sliced} onChange={setSliced} required compact />}
      {splits.some((s) => s.dest === 'polish') && (
        <section className="space-y-2 rounded-2xl bg-white p-4 shadow-sm" aria-label="To polish">
          <label className="block text-sm font-medium">Polish operator
            <select className="mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3" value={polishTo} onChange={(e) => setPolishTo(e.target.value)}>
              <option value="">Pick later…</option>{polishers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          {!facing && <p className="rounded-xl bg-amber-50 p-2.5 text-sm text-amber-900">These pieces were not faced: only an admin can send them to polish, with a reason.</p>}
          {!facing && plainAdmin && <input className="h-12 w-full rounded-xl border border-amber-300 bg-white px-3" placeholder="Admin override reason" aria-label="Admin override reason" value={reason} onChange={(e) => setReason(e.target.value)} />}
        </section>)}
      <p className="rounded-2xl bg-slate-900 p-3 text-sm font-semibold text-white" aria-live="polite">Total {total.toFixed(3)} ct · {splits.reduce((a, s) => a + (Number(s.count) || 0), 0)} pcs
        {inp.weight != null && total > 0 && <span className="block text-xs font-normal">Loss {lossText(Number(inp.weight), total)}</span>}</p>
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <button onClick={go} className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white">Receive · sign with PIN</button>
      {signing && <TwoSignOff first={job.outside ? undefined : { title: 'Returned by (laser)', suggest: job.to, allowedRoles: ['laser'] }} second={{ title: 'Received by', allowedRoles: ['laser', 'admin', 'supervisor'] }}
        onCancel={() => setSigning(false)} onSigned={async (ret) => { setSigning(false); await save(ret); }} />}
    </div>);
}
