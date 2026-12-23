'use client';
// Receive from polish (owner 05-12-2026): the height after polish one piece at a time (with the side that was polished shown),
// hold a damaged piece, optional photos, one PIN. Stock pieces go back to stock with the new height.
import { usePeNames } from '@/lib/peNames';
import { PeCode } from '@/components/PeCode';
import { useDraftState } from '@/lib/drafts';
import DraftBar from '@/components/DraftBar';
import { useEffect, useRef, useState } from 'react';
import HeightEntry from '@/components/floor/HeightEntry';
import Num from '@/components/Num';
import PhotoInput from '@/components/PhotoInput';
import SignOff, { TwoSignOff, usePinGate } from '@/components/SignOff';
import { act, type Batch } from '@/lib/floor';
import { layoutVer, verKey } from '@/lib/layout';
import { useHandovers } from '@/lib/handover';
import type { PhotoRef } from '@/lib/photos';
import { type PolishJob, refreshPolish, sideLabel } from '@/lib/polish';
import { isOwner } from '@/lib/desk';
import { useSession } from '@/lib/session';

export default function PolishReceive({ job, batch, done }: { job: PolishJob; batch: Batch | null; done: () => void }) {
  const [ver] = useState(() => layoutVer(job));   // the piece numbers this form was opened with (0153)
  const DK = verKey(`polish-receive:${job.id}`, { layout_version: ver });   // form draft on this phone (owner 16-12-2026)
  const { person, boot, can } = useSession(); const { gate, pinEl } = usePinGate();
  const [asking, setAsking] = useState(false); const [why, setWhy] = useState('');
  const [after, setAfter] = useDraftState<Record<string, string>>(DK, 'after', {}); const [held, setHeld] = useDraftState<Record<number, string>>(DK, 'held', {});
  // Pre-Polish H (vernier, default = the laser's post-facing H) and the polish-only Dia # helper (owner 19-12-2026, PR #3)
  const [pre, setPre] = useDraftState<Record<string, string>>(DK, 'pre', {}); const [dia, setDia] = useDraftState<Record<string, string>>(DK, 'dia', {}); const [byDia, setByDia] = useState(false);
  const [allPre, setAllPre] = useState('');   // admin: one Initial H for every piece
  const [photos, setPhotos] = useDraftState<PhotoRef[]>(DK, 'photos', []); const [err, setErr] = useState<string | null>(null);
  // owner 20-12-2026: Dia # is the polish operator's own helper while polishing: shown and entered only on the polish operator's screen
  const diaOn = person?.role === 'polish'; const cols = diaOn ? 'grid-cols-[2.2rem_1fr_1fr_1fr_3.5rem]' : 'grid-cols-[2.2rem_1fr_1fr_3.5rem]';
  // tapped while the job was still being confirmed: wait for it, then carry on to the PIN by itself (no second tap)
  const [queued, setQueued] = useState(false); const goRef = useRef<() => void>(() => {});
  // two people on the return too (owner 11-12-2026): who brings it back (polish) is named, the lab person who takes it enters the PIN
  const [signing, setSigning] = useState(false);
  // not yet confirmed by the polish person on their phone (owner 11-12-2026): nothing can come back before that
  const { waiting } = useHandovers(); const w = waiting(job.id);
  useEffect(() => { if (queued && !job.pending) { setQueued(false); goRef.current(); } }, [queued, job.pending]);
  const pname = usePeNames(job.pieces.map((x) => x.no));
  if (!person) return null;
  // Initial H (owner 21-12-2026): only a plain admin may change it (e.g. Kodllin's 1.00 mm placeholder on B22236–B22257); everyone else reads it
  const editPre = person.role === 'admin' && !isOwner(person, boot);
  const start = (x: { cell_no: number; before?: number | null }) => Number(pre[String(x.cell_no)] || x.before || 0);
  const byNo = new Map((batch?.cells ?? []).map((c) => [c.cell_no, c]));
  const cells = job.pieces.map((x, k) => byNo.get(x.cell_no) ?? { cell_no: x.cell_no, row: Math.floor(k / 6), col: k % 6 });
  const pc = (n: number) => job.pieces.find((x) => x.cell_no === n);
  const missing = job.pieces.filter((x) => !held[x.cell_no] && !(Number(after[String(x.cell_no)]) > 0));
  const go = () => {
    setErr(null);
    if (job.pending && !navigator.onLine) return setErr('This job is still being sent (no internet). Receive it once it is saved on the server.');
    if (job.pending) { setQueued(true); void refreshPolish(true); return; }
    if (missing.length) return setErr(`Enter the height after polish for piece ${missing.map((x) => x.cell_no).join(', ')}, or hold it.`);
    // polish only takes material off (owner 07-12-2026)
    const up = job.pieces.filter((x) => !held[x.cell_no] && start(x) > 0 && Number(after[String(x.cell_no)]) > start(x));
    if (up.length) return setErr(`Piece ${up.map((x) => x.cell_no).join(', ')}: height after polish is more than before. Polish cannot add height: measure again.`);
    setSigning(true);
  };
  const save = async (ret: { id: string } | null) => {
      await act('polish.receive', { job_id: job.id, job_no: job.job_no, batch_id: job.batch_id, layout_version: ver, photos, returned_by: ret?.id ?? null,
        rows: job.pieces.map((x) => (held[x.cell_no] ? { cell_no: x.cell_no, hold: true, reason: held[x.cell_no] } : { cell_no: x.cell_no, after: Number(after[String(x.cell_no)]), pre_polish_h: pre[String(x.cell_no)] ? Number(pre[String(x.cell_no)]) : x.before, dia_no: dia[String(x.cell_no)]?.trim() || null })) }, person.id, new Date(),
        // guided hand-off (owner 06-12-2026): polished pieces go into their next cycle; held ones wait in the hold box
        job.batch_id ? { ask: 'Start the next cycle?', next: [{ label: 'Start the next cycle', href: `/batch?id=${job.batch_id}` },
          ...(Object.keys(held).length && can('admin.manage') ? [{ label: `Hold box (${Object.keys(held).length} held)`, href: '/hold' }] : [])] } : undefined, { draft: DK });
      done();
  };
  goRef.current = go;
  return (
    <div className="space-y-4" data-kb-context={`${job.job_no ?? 'Polish'} · ${job.batch_no ?? 'Stock pieces'}`}>
      <DraftBar draft={DK} />
      <p className="rounded-2xl bg-white p-3 text-sm shadow-sm">{job.batch_no ? <PeCode no={job.batch_no} hint={{ kind: 'batch' }} /> : 'Stock pieces'} · {job.pieces.length} pcs · {job.sides_text}{job.to ? ` · with ${job.to}` : ''}
        <span className="block text-slate-500">sent {new Date(job.issued_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></p>
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <HeightEntry cells={cells} start={(n) => { const x = pc(n); return x ? start(x) : 0; }} values={after} label="piece" what="Height after polish" noGrow="Polish"
          note={(n) => { const x = pc(n); return x ? `${sideLabel(x.side)[0].toUpperCase()}${sideLabel(x.side).slice(1)} · ${x.no ? pname(x.no).code : ''}` : null; }}
          onChange={(n, v) => setAfter((s) => ({ ...s, [String(n)]: v }))}
          held={held} onHold={(n, r) => setHeld((s) => { const c = { ...s }; if (r) c[n] = r; else delete c[n]; return c; })} />
      </section>
      <section className="rounded-2xl bg-white p-4 shadow-sm" aria-label="Heights before polish">
        <div className="mb-2 flex items-center justify-between gap-2"><h3 className="font-semibold">Initial (pre-polish) H{diaOn ? ' · Die #' : ''}</h3>
          {diaOn && <button type="button" onClick={() => setByDia((v) => !v)} aria-pressed={byDia} className="h-10 rounded-full border border-slate-200 px-3 text-sm font-semibold">{byDia ? 'In piece order' : 'Sort by Die #'}</button>}</div>
        <div className={`grid ${cols} gap-2 text-xs font-medium text-slate-600`}><span>Pc</span><span>Laser post-facing H</span><span>{editPre ? 'Initial H (editable)' : 'Initial H'}</span>{diaOn && <span>Die # (only you see it)</span>}<span>Δ mm</span></div>
        {[...job.pieces].sort((a, b) => (byDia ? (Number(dia[String(a.cell_no)]) || 1e9) - (Number(dia[String(b.cell_no)]) || 1e9) : 0) || a.cell_no - b.cell_no).map((x) => {
          const k = String(x.cell_no); const p0 = Number(pre[k] || x.before || 0); const fin = Number(after[k] || 0);
          return <div key={k} className={`mt-1 grid ${cols} items-center gap-2`}>
            <span className="text-sm font-semibold">{x.cell_no}</span><span className="text-sm tabular-nums text-slate-600">{x.before != null ? Number(x.before).toFixed(3) : '—'}</span>
            {editPre ? <Num label="" ariaLabel={`Piece ${x.cell_no} pre-polish height (mm)`} value={pre[k] ?? (x.before != null ? String(x.before) : '')} onChange={(v) => setPre((s) => ({ ...s, [k]: v }))} />
              : <span className="text-sm font-semibold tabular-nums" aria-label={`Piece ${x.cell_no} pre-polish height`}>{p0 > 0 ? p0.toFixed(3) : '—'}</span>}
            {diaOn && <input aria-label={`Piece ${x.cell_no} Dia number`} className="h-12 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3" value={dia[k] ?? ''} onChange={(e) => setDia((s) => ({ ...s, [k]: e.target.value }))} />}
            <span className="text-sm tabular-nums text-slate-600">{p0 > 0 && fin > 0 ? (p0 - fin).toFixed(3) : '—'}</span></div>; })}
        {editPre && <div className="mt-3 flex items-end gap-2">
          <span className="min-w-0 flex-1"><Num label="Set all Initial H (mm)" ariaLabel="Set all Initial H (mm)" value={allPre} onChange={setAllPre} /></span>
          <button type="button" disabled={!(Number(allPre) > 0)} onClick={() => { setPre(Object.fromEntries(job.pieces.map((x) => [String(x.cell_no), allPre]))); setAllPre(''); }}
            className="h-12 shrink-0 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold disabled:opacity-50">Set all {job.pieces.length}</button></div>}
        <p className="mt-2 text-xs text-slate-500">Final H = the height after polish above; Δ = Pre-polish H − Final H. After receiving, the pieces go to acid boiling before the lab vault.</p>
      </section>
      <PhotoInput label="Photos (optional)" kind="polish" value={photos} onChange={setPhotos} />
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      {w && <p role="status" className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900"><b>Waiting for {w.to ?? 'the polish person'} to confirm</b> on their phone that they have these pieces. Receive opens after that.</p>}
      <button onClick={go} disabled={queued || !!w} className="btn-liquid press h-14 w-full rounded-2xl text-lg font-semibold text-white disabled:opacity-70">{queued ? 'Confirming the job with the server…' : `Receive ${job.pieces.length - Object.keys(held).length} pcs from polish · PIN`}</button>
      {can('polish.supervise') && !job.pending && (
        <section className="rounded-2xl bg-white p-4 shadow-sm">
          {!asking ? <button onClick={() => setAsking(true)} className="h-12 w-full rounded-xl border border-red-300 font-semibold text-red-700">Cancel this job (sent by mistake)…</button> : (
            <div className="space-y-2">
              <p className="text-sm text-slate-600">The pieces were not polished. Stock pieces go back to stock; batch pieces are back in the lab.</p>
              <input autoFocus aria-label="Cancel reason" value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Why? e.g. wrong piece" className="h-12 w-full rounded-xl border border-slate-300 px-3" />
              <div className="flex gap-2">
                <button disabled={!why.trim()} onClick={() => gate(`Cancel ${job.job_no ?? 'job'}`, async () => { await act('polish.cancel', { job_id: job.id, job_no: job.job_no, batch_id: job.batch_id, reason: why.trim() }, person.id); done(); })}
                  className="h-12 flex-1 rounded-xl bg-red-600 font-semibold text-white disabled:opacity-40">Cancel job · PIN</button>
                <button onClick={() => { setAsking(false); setWhy(''); }} className="h-12 flex-1 rounded-xl border border-slate-300 font-semibold">Keep it</button>
              </div>
            </div>)}
        </section>)}
      {/* polish sends it back with only their own PIN (owner 21-12-2026): Lab takes custody when admin / shift head accepts the "Back from polish" card */}
      {signing && (person.role === 'polish'
        ? <SignOff title="Returned by (polish)" signer={person.personId} onCancel={() => setSigning(false)} onSigned={async (me) => { setSigning(false); await save(me); }} />
        : <TwoSignOff first={{ title: 'Returned by (polish)', suggest: job.to }} second={{ title: 'Received by (lab)' }}
            onCancel={() => setSigning(false)} onSigned={async (ret) => { setSigning(false); await save(ret); }} />)}
      {pinEl}
    </div>);
}
