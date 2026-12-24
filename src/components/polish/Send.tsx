'use client';
// Polish "Enter work & send to Lab" (owner 23-12-2026, 0159): Initial H and Dia # per piece, the height after polish one piece at a time, ONE total
// ct, the group photo, one PIN. It then waits for the Lab Office admin. `reason`: an admin enters it for polish (kept in the log, no Dia #).
import { polishLot, useLotTexts } from '@/components/LotTitle';
import { usePeNames } from '@/lib/peNames';
import { useState } from 'react';
import DraftBar from '@/components/DraftBar';
import HeightEntry from '@/components/floor/HeightEntry';
import HeightsPaste from '@/components/floor/HeightsPaste';
import Num from '@/components/Num';
import PhotoInput from '@/components/PhotoInput';
import LossNote from '@/components/LossNote';
import { usePinGate } from '@/components/SignOff';
import { useDraftState } from '@/lib/drafts';
import { act, type Batch } from '@/lib/floor';
import { layoutVer, verKey } from '@/lib/layout';
import { uuid } from '@/lib/outbox';
import type { PhotoRef } from '@/lib/photos';
import { lossOf, shareOf } from '@/lib/passes';
import { type PolishJob, sideLabel } from '@/lib/polish';
import { ctWarning, hRange, initialH, type PolishWork, sendProblem, sendRows } from '@/lib/polishSend';
import { useSession } from '@/lib/session';

const card = 'rounded-2xl bg-white p-4 shadow-sm';
export default function PolishSend({ job: whole, batch, reason, done }: { job: PolishJob; batch: Batch | null; reason?: string; done: () => void }) {
  const [name] = useLotTexts([polishLot(whole)]); const all = whole.pieces;
  const [ver] = useState(() => layoutVer(whole));   // the piece numbers this form was opened with (0153)
  const DK = verKey(`polish-receive:${whole.id}`, { layout_version: ver });   // form draft on this phone; the old name, so what was typed before the update is still there
  const { person } = useSession(); const { gate, pinEl } = usePinGate(); const [sid] = useState(() => uuid());
  const [after, setAfter] = useDraftState<Record<string, string>>(DK, 'after', {}); const [held, setHeld] = useDraftState<Record<number, string>>(DK, 'held', {});
  const [pre, setPre] = useDraftState<Record<string, string>>(DK, 'pre', {}); const [dia, setDia] = useDraftState<Record<string, string>>(DK, 'dia', {}); const [byDia, setByDia] = useState(false);
  const [total, setTotal] = useDraftState(DK, 'total', ''); const [photos, setPhotos] = useDraftState<PhotoRef[]>(DK, 'photos', []);
  const [list, setList] = useState(true); const [allPre, setAllPre] = useState(''); const [err, setErr] = useState<string | null>(null);
  // some of the pieces can go back now (0173): `some` = their numbers, null = all of them. The rest stays on this job
  const [some, setSome] = useDraftState<number[] | null>(DK, 'some', null); const part = !!some && some.length < all.length; const job: PolishJob = part ? { ...whole, pieces: all.filter((x) => some!.includes(x.cell_no)), weight_in: shareOf(whole.weight_in, all, all.filter((x) => some!.includes(x.cell_no))) } : whole;
  const pname = usePeNames(all.map((x) => x.no));
  const op = person?.role === 'polish';   // owner 20-12-2026: Dia # is the polish operator's own helper: shown and entered only on their screen
  const w: PolishWork = { pre, after, dia, held }; const pc = (n: number) => job.pieces.find((x) => x.cell_no === n);
  const byNo = new Map((batch?.cells ?? []).map((c) => [c.cell_no, c]));
  const cells = job.pieces.map((x, k) => byNo.get(x.cell_no) ?? { cell_no: x.cell_no, row: Math.floor(k / 6), col: k % 6 });
  const n = job.pieces.length, nh = job.pieces.filter((x) => held[x.cell_no]).length, t = Number(total) || 0; const warn = ctWarning(total, job.weight_in);
  // ct off beside height off, once every piece has its height (0173)
  const polished = job.pieces.filter((x) => !held[x.cell_no]); const ready = polished.length > 0 && polished.every((x) => Number(after[x.cell_no]) > 0);
  const loss = warn || !t ? null : lossOf({ dept: 'polish', wi: job.weight_in, wo: t, pcs: n, ...(ready ? { hb: hRange(polished.map((x) => Number(initialH(w, x))))?.avg, ha: hRange(polished.map((x) => Number(after[x.cell_no])))?.avg } : {}) });
  const send = () => {
    const bad = part && !n ? 'Tap the pieces that go back now.' : sendProblem(job.pieces, w, total, photos.length); setErr(bad); if (bad) return;
    gate(`Send ${part ? `${n} of ${all.length}` : n} pcs · ${t.toFixed(2)} ct to Lab Office Vault`, async () => {
      await act('polish.send', { send_id: sid, job_id: job.id, job_no: job.job_no, batch_id: job.batch_id, layout_version: ver, total_weight: t, photos, count: n, rows: sendRows(job.pieces, w, op), ...(part ? { cells: job.pieces.map((x) => x.cell_no), left: all.length - n } : {}), ...(reason ? { override_reason: reason } : {}) },
        person!.id, undefined, undefined, { draft: DK });
      done();
    });
  };
  const cols = op ? 'grid-cols-[1.8rem_1fr_1fr_4.2rem_3.2rem]' : 'grid-cols-[1.8rem_1fr_1fr_3.6rem]';
  const sorted = [...job.pieces].sort((a, b) => (byDia ? (Number(dia[a.cell_no]) || 1e9) - (Number(dia[b.cell_no]) || 1e9) : 0) || a.cell_no - b.cell_no);
  return (
    <div className="space-y-4" data-kb-context={`${name} · Enter work`}>
      <DraftBar draft={DK} />
      {all.length > 1 && <section className={`${card} space-y-3`} aria-label="Which pieces go now">
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Which pieces go now">{([[false, `All ${all.length} pieces`], [true, 'Only some now']] as const).map(([v, label]) => (
          <button key={label} type="button" aria-pressed={(some != null) === v} onClick={() => { setErr(null); setSome(v ? some ?? [] : null); }} className={`min-h-12 rounded-xl border px-3 text-sm font-semibold ${(some != null) === v ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700'}`}>{label}</button>))}</div>
        {some && <><p className="text-sm text-slate-700">Tap the pieces that are finished. <b>{some.length} go now, {all.length - some.length} stay</b> at polish on this job.</p>
          <div className="grid grid-cols-6 gap-2 sm:grid-cols-8" role="group" aria-label="Pieces that go now">{[...all].sort((a, b) => a.cell_no - b.cell_no).map((x) => { const on = some.includes(x.cell_no); return (
            <button key={x.cell_no} type="button" aria-pressed={on} aria-label={`Piece ${x.cell_no}`} onClick={() => { setErr(null); setSome(on ? some.filter((k) => k !== x.cell_no) : [...some, x.cell_no]); }}
              className={`h-12 rounded-xl text-sm font-semibold tabular-nums ring-1 ring-inset ${on ? 'bg-emerald-700 text-white ring-emerald-700' : 'bg-white text-slate-700 ring-slate-300'}`}>{x.cell_no}</button>); })}</div></>}
      </section>}
      <section className={`${card} space-y-2`} aria-label="Initial heights">
        <div className="flex items-center justify-between gap-2"><h2 className="font-semibold">Initial (pre-polish) H{op ? ' · Dia #' : ''}</h2>
          <button type="button" onClick={() => setList(!list)} aria-expanded={list} className="min-h-11 shrink-0 text-sm font-medium text-sky-700 underline">{list ? 'Hide' : 'Show'}</button></div>
        <p className="text-sm text-slate-600">Filled in with the height it came with. Change it if you measured something else.</p>
        {list && <>
          <div className="flex items-end gap-2"><Num label="Same for all (mm)" ariaLabel="Set all Initial H (mm)" value={allPre} onChange={setAllPre} className="flex-1" />
            <button type="button" disabled={!(Number(allPre) > 0)} onClick={() => { setErr(null); setPre(Object.fromEntries(job.pieces.map((x) => [String(x.cell_no), allPre]))); setAllPre(''); }}
              className="h-12 rounded-xl border border-slate-300 bg-white px-4 font-medium disabled:opacity-40">Fill all</button></div>
          {op && <button type="button" onClick={() => setByDia((v) => !v)} aria-pressed={byDia} className="min-h-11 rounded-full border border-slate-300 px-4 text-sm font-semibold">{byDia ? 'In piece order' : 'Sort by Dia #'}</button>}
          <div className={`grid ${cols} items-end gap-2 text-xs font-medium text-slate-600`}><span>Pc</span><span>Came with</span><span>Initial H</span>{op && <span>Dia #</span>}<span className="text-right">Δ mm</span></div>
          {sorted.map((x) => { const k = String(x.cell_no); const p0 = Number(initialH(w, x)), fin = Number(after[k] || 0); return (
            <div key={k} className={`grid ${cols} items-center gap-2`}>
              <span className="text-sm font-semibold">{x.cell_no}</span><span className="text-sm tabular-nums text-slate-600">{x.before != null ? Number(x.before).toFixed(3) : '—'}</span>
              <Num label="" ariaLabel={`Piece ${x.cell_no} Initial height (mm)`} value={initialH(w, x)} onChange={(v) => { setErr(null); setPre((s) => ({ ...s, [k]: v })); }} />
              {op && <input aria-label={`Piece ${x.cell_no} Dia number`} className="mt-1 h-12 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-2" value={dia[k] ?? ''} onChange={(e) => setDia((s) => ({ ...s, [k]: e.target.value }))} />}
              <span className="text-right text-sm tabular-nums text-slate-600">{held[x.cell_no] ? 'hold' : p0 > 0 && fin > 0 ? (p0 - fin).toFixed(3) : '—'}</span></div>); })}
          {op && <p className="text-xs text-slate-500">Dia # is optional. Only you see it.</p>}</>}
      </section>
      <section className={`${card} space-y-3`} aria-label="Height after polish">
        <h2 className="font-semibold">Post-polish H</h2>
        <HeightsPaste cellNos={job.pieces.filter((x) => !held[x.cell_no]).map((x) => x.cell_no)} onFill={(v) => setAfter((s) => ({ ...s, ...v }))} />
        <HeightEntry cells={cells} start={(k) => { const x = pc(k); return x ? Number(initialH(w, x)) || 0 : 0; }} values={after} label="piece" what="Height after polish" noGrow="Polish"
          note={(k) => { const x = pc(k); return x ? `${sideLabel(x.side)[0].toUpperCase()}${sideLabel(x.side).slice(1)}${x.no ? ` · ${pname(x.no).code}` : ''}` : null; }}
          onChange={(k, v) => { setErr(null); setAfter((s) => ({ ...s, [String(k)]: v })); }}
          held={held} onHold={(k, r) => setHeld((s) => { const c = { ...s }; if (r) c[k] = r; else delete c[k]; return c; })} />
      </section>
      <section className={`${card} space-y-2`} aria-label="Weight">
        <Num label={part ? `Total ct of these ${n} pieces only${nh ? ', held ones too' : ''}` : `Total ct of all ${n} pieces together${nh ? ', held ones too' : ''}`} ariaLabel="Total ct" unit="ct" value={total} onChange={(v) => { setErr(null); setTotal(v); }} />
        {job.weight_in != null && <p className="text-sm text-slate-600">{part ? 'About ' : ''}{Number(job.weight_in).toFixed(3)} ct went to polish{part ? ` for these ${n} (their share of ${Number(whole.weight_in).toFixed(3)} ct)` : ''}</p>}
        {warn && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><b>Check the scale.</b> {warn} You can still send it.</p>}
        <LossNote l={loss} />
      </section>
      <section className={card} aria-label="Group photo"><PhotoInput label="Group photo: every piece clearly in it" kind="polish" value={photos} onChange={(v) => { setErr(null); setPhotos(v); }} required /></section>
      {err && <p className="text-sm font-medium text-red-700" role="alert">{err}</p>}
      <button type="button" onClick={send} className="min-h-14 w-full rounded-2xl bg-slate-900 px-3 py-2 text-lg font-semibold text-white">{part ? `Send ${n} of ${all.length} to Lab Office Vault` : 'Send to Lab Office Vault'}{t > 0 ? ` · ${t.toFixed(2)} ct` : ''} · PIN</button>
      {pinEl}
    </div>);
}
