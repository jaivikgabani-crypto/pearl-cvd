'use client';
// Polish "Enter work & send to Lab" (owner 23-12-2026, 0159; one table and a draft on the server 27-12-2026, 0179): the same columns as the floor sheet,
// Sr # | Before | Die No. | After | Loss, all in µm. Filled in over the 1-2 hours of the ghanti, on any phone, without a PIN; ONE total ct, the group
// photo and one PIN send it. `reason`: an admin enters it for polish (kept in the log, no Die No.).
import { useState } from 'react';
import { clean, Off, UmBox } from '@/components/laser/HeightTable';
import HeightsPaste from '@/components/floor/HeightsPaste';
import HoldPick from '@/components/HoldPick';
import LossNote from '@/components/LossNote';
import Num from '@/components/Num';
import PartPick from '@/components/PartPick';
import { PeCode } from '@/components/PeCode';
import PhotoInput from '@/components/PhotoInput';
import type { Sent } from '@/components/SentLot';
import { usePinGate } from '@/components/SignOff';
import WorkDraft from '@/components/WorkDraft';
import { act } from '@/lib/floor';
import { type HoldTag, holdText } from '@/lib/hold';
import { parseUm, unitMistake } from '@/lib/laserLot';
import { layoutVer } from '@/lib/layout';
import { uuid } from '@/lib/outbox';
import type { PacketBrief } from '@/lib/packetCard';
import { dropPacketCodes } from '@/lib/packets';
import { lossOf, shareOf } from '@/lib/passes';
import type { PhotoRef } from '@/lib/photos';
import { type PolishJob, type PolishPiece, sideLabel } from '@/lib/polish';
import { byDie, ctWarning, hRange, initialH, type PolishWork, preOff, sendProblem, sendRows } from '@/lib/polishSend';
import { pieceKey, staleWeigh, stillComing, waveOf } from '@/lib/polishWaves';
import { useServerDraft } from '@/lib/serverDraft';
import { useSession } from '@/lib/session';

const card = 'rounded-2xl bg-white p-4 shadow-sm';
const chip = (on: boolean) => `min-h-11 rounded-xl border px-3 text-sm font-semibold ${on ? 'ui-picked' : 'border-slate-200 bg-white text-slate-700'}`;
/** `ver`: the piece numbers it was typed with (0153) */
interface Draft extends PolishWork { ver: number; total: string; photos: PhotoRef[]; /** the pieces that go now; null = all */ some: number[] | null; /** the pieces the total and photo are of (0203): a wave that arrives makes them void */ for: string }
const without = <T,>(o: Record<string | number, T>, gone: number[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !gone.includes(Number(k))));

function Hold({ x, held, ct, setCt, set, close }: { x: PolishPiece; held?: string; /** its own ct: it leaves the group (0184) */ ct: string; setCt: (v: string) => void; set: (r: string | null) => void; close: () => void }) {
  const [tag, setTag] = useState<HoldTag | null>(null); const [why, setWhy] = useState(''); const own = <Num label="Its own weight (ct)" ariaLabel={`Held piece ${x.cell_no} own weight (ct)`} unit="ct" value={ct} onChange={setCt} />;
  return (
    <div role="group" aria-label={`Piece ${x.cell_no}: hold`} className="space-y-2 rounded-xl bg-slate-500/5 p-3 text-sm">
      <p>{x.no && <PeCode no={x.no} />} <span className="text-slate-600">{sideLabel(x.side)}</span></p>
      {held ? <>{own}<button type="button" onClick={() => { set(null); close(); }} className="press min-h-11 font-semibold text-slate-900 underline">Take off hold</button></> : <>
        <HoldPick value={tag} onChange={setTag} />
        {tag && own}{tag && <div className="flex gap-2"><input value={why} onChange={(e) => setWhy(e.target.value)} maxLength={80} placeholder="Why? e.g. chip" aria-label={`Why is piece ${x.cell_no} held`} className="h-12 min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3" />
          <button type="button" disabled={!why.trim() || !(Number(ct) > 0)} onClick={() => { set(holdText(tag, why)); close(); }} className="h-12 rounded-xl btn-liquid px-4 font-semibold disabled:opacity-40">Hold</button></div>}</>}
      <button type="button" onClick={close} className="press min-h-11 font-semibold text-slate-900 underline">Close</button>
    </div>);
}

export default function PolishSend({ job: whole, reason, onSent }: { job: PolishJob; reason?: string; onSent: (s: Sent) => void }) {
  const all = whole.pieces; const [ver] = useState(() => layoutVer(whole));
  const { person } = useSession(); const { gate, pinEl } = usePinGate(); const [sid, setSid] = useState(() => uuid());
  const [blank] = useState<Draft>(() => ({ ver, pre: {}, after: {}, dia: {}, held: {}, total: '', photos: [], some: null, for: '' }));
  const d = useServerDraft<Draft>('polish', whole.id, blank); const typed: Draft = d.v.ver === ver ? { ...blank, ...d.v } : blank;   // pieces were moved since: the old numbers say nothing
  const [err, setErr] = useState<string | null>(null); const [order, setOrder] = useState<number[] | null>(null); const [open, setOpen] = useState<number | null>(null); const [allPre, setAllPre] = useState(''); const [onlyNew, setOnlyNew] = useState(false);
  // a total typed by an older app says nothing about its pieces: they are the ones on the card now (the server voids it when others join, 0188 / 0203)
  const put = (v: Partial<Draft> | ((x: Draft) => Partial<Draft>)) => { setErr(null); d.set((x) => { const b = x.ver === ver ? { ...blank, ...x } : blank; if (!b.for && (b.total || b.photos.length)) b.for = key; return { ...b, ...(typeof v === 'function' ? v(b) : v) }; }); };
  // some of the pieces can go back now (0173): the rest stays on this job
  const some = typed.some && typed.some.filter((k) => all.some((x) => x.cell_no === k)); const part = !!some && some.length < all.length; const job: PolishJob = part ? { ...whole, pieces: all.filter((x) => some!.includes(x.cell_no)), weight_in: shareOf(whole.weight_in, all, all.filter((x) => some!.includes(x.cell_no))) } : whole;
  const key = pieceKey(job.pieces); const stale = staleWeigh(typed, key); const w: Draft = stale ? { ...typed, total: '', photos: [] } : typed;
  // a total ct counts only for the pieces it was weighed with: another pick, another weighing
  const [reweigh, setReweigh] = useState(false);
  const pickSome = (next: number[] | null) => { const set = (s: number[] | null) => all.map((x) => x.cell_no).filter((k) => !s || s.includes(k)).join(); const changed = set(next) !== set(some);
    if (changed && w.total) setReweigh(true); put(changed ? { some: next, total: '' } : { some: next }); };
  const none = part && !job.pieces.length;
  const op = person?.role === 'polish';   // owner 20-12-2026: Die No. is the polish operator's own helper: shown and entered only on their screen
  const n = job.pieces.length, nh = job.pieces.filter((x) => w.held[x.cell_no]).length, t = Number(w.total) || 0; const warn = ctWarning(w.total, job.weight_in);
  const um = (v: string | undefined) => parseUm(v, true); const pre = (x: PolishPiece) => initialH(w, x);
  // ct off beside height off, once every piece has its height (0173)
  const polished = job.pieces.filter((x) => !w.held[x.cell_no]); const ready = polished.length > 0 && polished.every((x) => um(w.after[x.cell_no]) && um(pre(x)));
  const loss = warn || !t ? null : lossOf({ dept: 'polish', wi: job.weight_in, wo: t, pcs: n, ...(ready ? { hb: hRange(polished.map((x) => um(pre(x))! / 1000))?.avg, ha: hRange(polished.map((x) => um(w.after[x.cell_no])! / 1000))?.avg } : {}) });
  const at = (k: number) => { const i = order!.indexOf(k); return i < 0 ? order!.length + k : i; };   // a piece that joined since the sort: after the others
  const off = polished.filter((x) => preOff(w, x)); const sorted = order ? [...job.pieces].sort((a, b) => at(a.cell_no) - at(b.cell_no)) : [...job.pieces].sort((a, b) => a.cell_no - b.cell_no);
  // which wave each piece came in (0203); the newest one can be shown on its own. It only hides rows: what is sent stays the same
  const wave = waveOf(whole.waves); const waveNo = (x: PolishPiece) => wave.get(x.piece_id ?? '');
  const newest = Math.max(0, ...job.pieces.map((x) => waveNo(x) ?? 0)); const fresh = job.pieces.filter((x) => waveNo(x) === newest).length;
  const narrow = onlyNew && newest > 1 && fresh < job.pieces.length; const shown = narrow ? sorted.filter((x) => waveNo(x) === newest) : sorted;
  const coming = stillComing(whole.source, part);
  const send = () => {
    const bad = sendProblem(job.pieces, w, w.total, w.photos.length); setErr(bad); if (bad) return;
    gate(`Send ${part ? `${n} of ${all.length}` : n} pcs · ${t.toFixed(2)} ct to Lab Office Vault`, async () => {
      let r: { packets?: PacketBrief[] } | null = null; const left = all.length - n;
      await act('polish.send', { send_id: sid, job_id: job.id, job_no: job.job_no, batch_id: job.batch_id, layout_version: ver, total_weight: t, photos: w.photos, count: n, rows: sendRows(job.pieces, w, op), ...(part ? { cells: job.pieces.map((x) => x.cell_no), left } : {}), ...(reason ? { override_reason: reason } : {}) },
        person!.id, undefined, undefined, { onResult: (x) => { r = x as typeof r; } });
      const packets = (r as { packets?: PacketBrief[] } | null)?.packets ?? []; dropPacketCodes(packets.map((p) => p.id)); const gone = job.pieces.map((x) => x.cell_no);
      d.sent(part ? { ...blank, pre: without(w.pre, gone), after: without(w.after, gone), dia: without(w.dia, gone), held: without(w.held, gone) as Record<number, string>, heldCt: without(w.heldCt ?? {}, gone) } : null); setSid(uuid());
      onSent({ title: 'Sent to Lab Office Vault', facts: `${n} pcs · ${t.toFixed(2)} ct${job.weight_in != null ? ` (${part ? 'about ' : ''}${Number(job.weight_in).toFixed(2)} ct before)` : ''}`, waits: ['Waits for the PIN of the Lab Office.'], packets, left: part ? left : 0, jobNo: job.job_no });
    });
  };
  const grid = `grid ${op ? 'grid-cols-[2.75rem_minmax(0,1fr)_3.5rem_minmax(0,1fr)_2.75rem]' : 'grid-cols-[2.75rem_minmax(0,1fr)_minmax(0,1fr)_3.25rem]'} items-center gap-1.5`;
  return (
    <div className="space-y-4">
      <WorkDraft d={d} />
      {all.length > 1 && <section className={`${card} space-y-2`} aria-label="Which pieces go now">
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Which pieces go now"><button type="button" aria-pressed={!some} onClick={() => pickSome(null)} className={chip(!some)}>All {all.length} pieces</button>
          <button type="button" aria-pressed={!!some} onClick={() => pickSome(some ?? [])} className={chip(!!some)}>Only some now</button></div>
        {some && <PartPick items={all.map((x) => ({ key: String(x.cell_no), no: x.cell_no }))} picked={some.map(String)} set={(k) => pickSome(k.map(Number))} stays={whole.job_no ?? 'this job'} />}
        {reweigh && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">The pieces changed: weigh them again and enter the total ct.</p>}
      </section>}
      {none ? <p className={`${card} text-center text-sm text-slate-600`}>Pick the pieces going now to enter heights.</p> : <>
      <section className={`${card} space-y-3`} aria-label="Heights before and after polish">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Heights in µm</h2>
          {op && <button type="button" onClick={() => setOrder(order ? null : byDie(all, w.dia).map((x) => x.cell_no))} aria-pressed={!!order} className={chip(!!order)}>{order ? 'In piece order' : 'Sort by Die #'}</button>}</div>
        <p className="text-sm text-slate-600">Before is filled in from the laser. Tap the Sr # to hold a piece.</p>
        {newest > 1 && fresh < job.pieces.length && <div data-keep-kb className="flex gap-2" role="group" aria-label="Which wave to show">
          <button type="button" aria-pressed={!narrow} onClick={() => setOnlyNew(false)} className={chip(!narrow)}>All {job.pieces.length}</button>
          <button type="button" aria-pressed={narrow} onClick={() => setOnlyNew(true)} className={chip(narrow)}>W{newest} new · {fresh}</button></div>}
        <div data-keep-kb className="space-y-1.5" role="group" aria-label="Height table" data-cols>
          <div className={`${grid} text-xs font-semibold text-slate-600`} aria-hidden><span>Sr #</span><span className="text-right">Before Polish Ht (µm)</span>{op && <span className="text-center">Die No.</span>}<span className="text-right">After Polish Ht (µm)</span><span className="text-right">Loss (µm)</span></div>
          {shown.map((x) => { const k = String(x.cell_no); const b = um(pre(x)), a = um(w.after[k]); const held = w.held[x.cell_no]; return (
            <div key={k} className="space-y-1">
              <div className={grid}>
                <button type="button" aria-expanded={open === x.cell_no} aria-label={`Piece ${k}: hold or more`} onClick={() => setOpen(open === x.cell_no ? null : x.cell_no)} className={`press h-12 w-11 rounded-lg text-sm font-bold leading-tight tabular-nums ${held ? 'bg-red-600 text-white' : 'bg-slate-500/10 text-slate-900'}`}>{k}{waveNo(x) != null && <span className="block text-[10px] font-semibold">W{waveNo(x)}</span>}</button>
                <UmBox col="b" tidy={(v) => v.trim()} label={`Piece ${k} height before polish (µm)`} value={pre(x)} known={w.pre[k] === undefined && !!pre(x)} bad={unitMistake(b, Number(x.before) * 1000)} onChange={(v) => put((s) => ({ pre: { ...s.pre, [k]: v } }))} />
                {op && <input data-col="die" aria-label={`Piece ${k} Die number`} enterKeyHint="next" value={w.dia[k] ?? ''} maxLength={12} onChange={(e) => put((s) => ({ dia: { ...s.dia, [k]: e.target.value } }))} className="h-12 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-1 text-center" />}
                {held ? <span className="text-right text-sm font-bold text-red-700">ON HOLD</span> : <UmBox col="a" tidy={(v) => v.trim()} label={`Piece ${k} height after polish (µm)`} value={w.after[k] ?? ''} bad={unitMistake(a, b) || (a != null && b != null && a > b)} onChange={(v) => put((s) => ({ after: { ...s.after, [k]: v } }))} />}
                {held ? <span /> : <Off b={b} a={a} />}
              </div>
              {held && <p className="text-xs text-red-700">{held}{Number(w.heldCt?.[k]) > 0 ? ` · ${Number(w.heldCt![k]).toFixed(2)} ct` : ' · tap the number and enter its ct'}</p>}
              {!held && preOff(w, x) && <p className="text-right text-xs text-amber-900">Laser said {Math.round(Number(x.before) * 1000)} µm</p>}
              {open === x.cell_no && <Hold x={x} held={held} ct={w.heldCt?.[k] ?? ''} setCt={(v) => put((s) => ({ heldCt: { ...s.heldCt, [k]: v } }))} close={() => setOpen(null)} set={(r) => put((s) => { const c = { ...s.held }; if (r) c[x.cell_no] = r; else delete c[x.cell_no]; return { held: c }; })} />}
            </div>); })}
        </div>
        {off.length > 0 && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><b>Check piece {off.map((x) => x.cell_no).join(', ')}.</b> The height before polish is more than 5% away from what the laser measured. You can still send it.</p>}
        <HeightsPaste um cellNos={job.pieces.filter((x) => !w.held[x.cell_no]).map((x) => x.cell_no)} onFill={(v) => put((s) => ({ after: { ...s.after, ...Object.fromEntries(Object.entries(v).map(([k, y]) => [k, String(parseUm(y) ?? '')])) } }))} />
        <details className="text-sm"><summary className="flex min-h-11 cursor-pointer items-center font-medium text-slate-900 underline">Same height before for all</summary>
          <div className="flex items-end gap-2"><label className="flex-1 font-medium">Before µm<UmBox label="Height before polish for all (µm)" value={allPre} onChange={(v) => setAllPre(clean(v))} tidy={(v) => v.trim()} /></label>
            <button type="button" disabled={!um(allPre) || unitMistake(um(allPre))} onClick={() => { put({ pre: Object.fromEntries(job.pieces.map((x) => [String(x.cell_no), allPre])) }); setAllPre(''); }} className="h-12 rounded-xl border border-slate-300 bg-white px-4 font-medium disabled:opacity-40">Fill all</button></div></details>
        {op && <p className="text-xs text-slate-600">Die No. is optional. Only polish sees it.</p>}
      </section>
      <section className={`${card} space-y-2`} aria-label="Weight">
        <Num label={part ? `Total ct of these ${n} pieces only${nh ? ', held ones too' : ''}` : `Total ct of all ${n} pieces together${nh ? ', held ones too' : ''}`} ariaLabel="Total ct" unit="ct" value={w.total} onChange={(v) => { setReweigh(false); put((s) => ({ total: v, for: key, photos: s.for === key ? s.photos : [] })); }} />
        {stale && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><b>The pieces on this card changed.</b> Weigh all {n} again and take a new group photo. The heights and Die Nos. typed are all kept.</p>}
        {job.weight_in != null && <p className="text-sm text-slate-600">{part ? 'About ' : ''}{Number(job.weight_in).toFixed(3)} ct went to polish{part ? ` for these ${n} (their share of ${Number(whole.weight_in).toFixed(3)} ct)` : ''}. The new total takes its place.</p>}
        {nh > 0 && <p className="text-sm text-slate-600">Weigh the held piece{nh === 1 ? '' : 's'} with the others. {nh === 1 ? 'Its' : 'Their'} own ct is then taken off by itself.</p>}
        {warn && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><b>Check the scale.</b> {warn} You can still send it.</p>}
        <LossNote l={loss} />
      </section>
      <section className={card} aria-label="Group photo"><PhotoInput label="Group photo: every piece clearly in it" kind="polish" value={w.photos} onChange={(v) => put((s) => ({ photos: v, for: key, total: s.for === key ? s.total : '' }))} required /></section>
      {err && <p className="text-sm font-medium text-red-700" role="alert">{err}</p>}
      {coming && <p role="note" data-still-coming className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{coming}</p>}
      <button type="button" onClick={send} disabled={d.state === 'conflict' || d.state === 'loading'} className="min-h-14 w-full rounded-2xl btn-liquid px-3 py-2 text-lg font-semibold disabled:opacity-50">{part ? `Send ${n} of ${all.length} to Lab Office Vault` : 'Send to Lab Office Vault'}{t > 0 ? ` · ${t.toFixed(2)} ct` : ''} · PIN</button>
      </>}
      {pinEl}
    </div>);
}
