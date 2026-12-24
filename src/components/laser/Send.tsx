'use client';
// "Enter work & send" (owner 23-12-2026, 0157): the laser enters what it did (ct, height before → after), takes one group photo and sends
// the lot to Polish or the Lab Office Vault, all in one save with its own PIN. An admin can do it for the laser with a reason.
import { peShown, usePeNames } from '@/lib/peNames';
import { PeCode } from '@/components/PeCode';
import { useState } from 'react';
import DraftBar from '@/components/DraftBar';
import Dest from '@/components/laser/Dest';
import Num from '@/components/Num';
import PhotoInput from '@/components/PhotoInput';
import HeightEntry from '@/components/floor/HeightEntry';
import HeightsPaste from '@/components/floor/HeightsPaste';
import LossNote from '@/components/LossNote';
import { usePinGate } from '@/components/SignOff';
import { laserLot, useLotTexts } from '@/components/LotTitle';
import { Loading, SeedBadge } from '@/components/ui';
import { useDraftState } from '@/lib/drafts';
import { act, useFloor } from '@/lib/floor';
import { lossOf } from '@/lib/passes';
import { hRange } from '@/lib/polishSend';
import { type Laser, type LaserInput, type LaserJob, lossText, piecesText } from '@/lib/laser';
import { beforeOf, blankPart, cutsOf, type Dest as To, inLot, KIND_TEXT, type Part, partName, type SepCell, type SepWork, sidesPayload, startParts, startWork, weighEach, whyNotPolish, type Work, workKinds, workPayload, workProblem, workWeight } from '@/lib/laserSend';
import { layoutVer, verKey } from '@/lib/layout';
import { uuid } from '@/lib/outbox';
import type { PhotoRef } from '@/lib/photos';
import type { Side } from '@/lib/polish';
import { useSession } from '@/lib/session';
import { pickedOr, staffFor, staffName } from '@/lib/staff';

const card = 'rounded-2xl bg-white p-4 shadow-sm';
const chip = (on: boolean) => `min-h-11 rounded-xl border px-3 text-sm font-semibold ${on ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700'}`;

/** ct and height before → after of one piece; the size under it only when asked for */
function PartRow({ title, p, set, size, onRemove, kind }: { title: string; p: Part; set: (v: Partial<Part>) => void; size?: boolean; onRemove?: () => void; kind?: boolean }) {
  return (
    <div className="space-y-2 rounded-xl border border-slate-200 p-3" role="group" aria-label={title}>
      <div className="flex min-h-8 items-center justify-between gap-2"><b className="min-w-0 break-words text-sm">{title}</b>
        {onRemove && <button type="button" onClick={onRemove} aria-label={`Remove ${title}`} className="min-h-11 px-2 text-sm font-medium text-red-700">Remove</button>}</div>
      {kind && <div className="grid grid-cols-2 gap-2" role="group" aria-label={`${title} becomes`}>{(['seed', 'block'] as const).map((k) => (
        <button key={k} type="button" aria-pressed={(p.kind ?? 'seed') === k} onClick={() => set({ kind: k })} className={chip((p.kind ?? 'seed') === k)}>{k === 'seed' ? 'New seed' : 'New block'}</button>))}</div>}
      <div className="grid grid-cols-3 gap-2">
        <Num label="Ct" ariaLabel={`${title} ct`} value={p.weight} onChange={(v) => set({ weight: v })} />
        <Num label="H before" ariaLabel={`${title} height before (mm)`} value={p.before} onChange={(v) => set({ before: v })} />
        <Num label="H after" ariaLabel={`${title} height after (mm)`} value={p.height} onChange={(v) => set({ height: v })} />
        {size && <><Num label="L" ariaLabel={`${title} length (mm)`} value={p.length} onChange={(v) => set({ length: v })} /><Num label="W" ariaLabel={`${title} width (mm)`} value={p.width} onChange={(v) => set({ width: v })} /></>}
      </div>
    </div>);
}

/** one piece that is not separated: the same piece, seed taken off, or sliced */
function PieceWork({ job, i, w, set }: { job: LaserJob; i: LaserInput; w: Work; set: (w: Work) => void }) {
  const [size, setSize] = useState(false); const kinds = workKinds(job, i);
  const part = (k: number, v: Partial<Part>) => set({ ...w, parts: w.parts.map((p, x) => (x === k ? { ...p, ...v } : p)) });
  const out = workWeight(job, w, []); const name = usePeNames([i.piece_no, i.seed?.seed_no]); const shown = { piece_no: name(i.piece_no, i).code, seed: i.seed && { ...i.seed, seed_no: name(i.seed.seed_no).code } };
  return (
    <section className={`${card} space-y-3`} aria-label={shown.piece_no}>
      <p className="text-sm"><PeCode no={i.piece_no} hint={i} /> · issued {i.weight ?? '—'} ct · {i.length ?? '—'}×{i.width ?? '—'}×{i.height ?? '—'} <SeedBadge attached={i.piece_type === 'chocolate' ? true : i.has_seed} /></p>
      {i.piece_type === 'block' && <div className="flex flex-wrap gap-2" role="group" aria-label="What was done">{kinds.map((k) => (
        <button key={k} type="button" aria-pressed={w.kind === k} onClick={() => w.kind !== k && set({ ...w, kind: k, parts: startParts(k, i) })} className={chip(w.kind === k)}>{KIND_TEXT[k]}</button>))}</div>}
      {w.kind === 'slice' && <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium">Sliced into <b>{w.parts.length}</b> parts</span>
        <span className="flex gap-2"><button type="button" aria-label="One part less" disabled={w.parts.length <= 2} onClick={() => set({ ...w, parts: w.parts.slice(0, -1) })} className="h-11 w-12 rounded-xl border border-slate-300 bg-white text-lg disabled:opacity-40">−</button>
          <button type="button" aria-label="One part more" onClick={() => set({ ...w, parts: [...w.parts, startParts('slice', i)[1]] })} className="h-11 w-12 rounded-xl border border-slate-300 bg-white text-lg">+</button></span></div>}
      {w.parts.map((p, k) => <PartRow key={k} title={partName(w, k, shown)} p={p} set={(v) => part(k, v)} size={size} kind={w.kind === 'slice' && k > 0} />)}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className={out && i.weight != null && out > Number(i.weight) ? 'font-semibold text-red-700' : 'text-slate-600'}>{out ? <>{out.toFixed(3)} ct{i.weight != null ? ` · loss ${lossText(Number(i.weight), out)}` : ''}</> : i.piece_type === 'chocolate' ? '' : 'Not in this lot until you type its ct'}</span>
        <button type="button" onClick={() => setSize(!size)} aria-expanded={size} className="min-h-11 font-medium text-sky-700 underline">{size ? 'Hide L / W' : 'L / W changed?'}</button></div>
    </section>);
}

/** a chocolate that came back as its pieces: height before (from the Result) → after per piece, and ONE total ct */
function Separated({ job, i, sep, set, cells, places }: { job: LaserJob; i: LaserInput; sep: SepWork; set: (s: SepWork) => void; cells: SepCell[]; places: { cell_no: number; row: number; col: number }[] }) {
  const [more, setMore] = useState(false); const [bef, setBef] = useState(false); const [all, setAll] = useState('');
  const each = weighEach(job), slicing = !!job.processes?.includes('Slice'), seedOff = !!job.processes?.includes('Seed Remove');
  const go = cells.filter((c) => !sep.held[c.cell_no]); const heldNos = cells.filter((c) => sep.held[c.cell_no]);
  const w: Work = { kind: 'separate', parts: [], sep }; const out = workWeight(job, w, cells);
  const wt = (n: number, v: string) => set({ ...sep, wts: { ...sep.wts, [n]: v } });
  const cut = (n: number, k: number, v: Partial<Part>) => set({ ...sep, cuts: { ...sep.cuts, [n]: cutsOf(sep, n).map((p, x) => (x === k ? { ...p, ...v } : p)) } });
  return (
    <>
      <section className={`${card} space-y-3`} aria-label="Heights">
        <div className="flex items-baseline justify-between gap-2"><h2 className="font-semibold">Height before</h2>
          <button type="button" onClick={() => setBef(!bef)} aria-expanded={bef} className="min-h-11 text-sm font-medium text-sky-700 underline">{bef ? 'Done' : 'Change'}</button></div>
        <p className="text-sm text-slate-600">Filled in from the Result{cells.some((c) => !Number(beforeOf(sep, c))) ? '. Some are missing: tap Change.' : '. Change it if you measured something else.'}</p>
        {bef && <>
          <div className="flex items-end gap-2"><Num label="Same for all (mm)" value={all} onChange={setAll} className="flex-1" />
            <button type="button" disabled={!Number(all)} onClick={() => set({ ...sep, before: Object.fromEntries(cells.map((c) => [String(c.cell_no), all])) })} className="h-12 rounded-xl border border-slate-300 bg-white px-4 font-medium disabled:opacity-40">Fill all</button></div>
          <div className="grid grid-cols-4 gap-2">{go.map((c) => <Num key={c.cell_no} label={`#${c.cell_no}`} ariaLabel={`Piece ${c.cell_no} height before (mm)`} value={beforeOf(sep, c)} onChange={(v) => set({ ...sep, before: { ...sep.before, [c.cell_no]: v } })} />)}</div></>}
        <h2 className="font-semibold">Height after</h2>
        <HeightsPaste cellNos={go.map((c) => c.cell_no)} onFill={(v) => set({ ...sep, height: { ...sep.height, ...v } })} />
        <HeightEntry cells={places} start={(n) => Number(beforeOf(sep, cells.find((c) => c.cell_no === n)!)) || 0} values={sep.height} label="piece" what="Height after laser" noGrow="The laser"
          onChange={(n, v) => set({ ...sep, height: { ...sep.height, [String(n)]: v } })}
          held={sep.held} onHold={(n, r) => { const h = { ...sep.held }; if (r) h[n] = r; else delete h[n]; set({ ...sep, held: h }); }} />
      </section>
      <section className={`${card} space-y-3`} aria-label="Weight">
        <h2 className="font-semibold">{each ? 'Ct of each piece' : 'Total ct of all pieces'}</h2>
        {!each && <Num label="All pieces together, held ones too" ariaLabel="Total ct" unit="ct" value={Object.values(sep.wts).filter(Boolean).length === cells.length ? out?.toFixed(3) ?? '' : sep.total} onChange={(v) => set({ ...sep, total: v })} />}
        {!each && heldNos.length > 0 && <><p className="text-sm text-slate-600">On hold: weigh each one on its own too.</p>
          <div className="grid grid-cols-3 gap-2">{heldNos.map((c) => <Num key={c.cell_no} label={`#${c.cell_no} held`} ariaLabel={`Piece ${c.cell_no} ct`} value={sep.wts[c.cell_no] ?? ''} onChange={(v) => wt(c.cell_no, v)} />)}</div></>}
        {!each && <button type="button" onClick={() => setMore(!more)} aria-expanded={more} className="min-h-11 text-sm font-medium text-sky-700 underline">{more ? 'Hide ct per piece' : 'Add ct per piece (optional)'}</button>}
        {(each ? !slicing && !seedOff : more) && <div className="grid grid-cols-3 gap-2">{go.map((c) => <Num key={c.cell_no} label={`#${c.cell_no}`} ariaLabel={`Piece ${c.cell_no} ct`} value={sep.wts[c.cell_no] ?? ''} onChange={(v) => wt(c.cell_no, v)} />)}</div>}
        {each && cells.map((c) => { const n = c.cell_no; return (
          <div key={n} className="space-y-2 border-t border-slate-100 pt-3" role="group" aria-label={`Piece ${n}`}>
            <Num label={`Piece ${n}${sep.held[n] ? ' · on hold' : ' · block that goes on'}`} ariaLabel={`Piece ${n} ct`} unit="ct" value={sep.wts[n] ?? ''} onChange={(v) => wt(n, v)} />
            {!sep.held[n] && seedOff && c.seed && <PartRow title={`Seed of piece ${n}`} p={{ ...blankPart, ...sep.seeds[n] }} set={(v) => set({ ...sep, seeds: { ...sep.seeds, [n]: { ...blankPart, ...sep.seeds[n], ...v } } })} />}
            {!sep.held[n] && slicing && <>{cutsOf(sep, n).map((p, k) => <PartRow key={k} title={`Piece ${n}, slice ${k + 1} · new seed`} p={p} set={(v) => cut(n, k, v)} size
              onRemove={cutsOf(sep, n).length > 1 ? () => set({ ...sep, cuts: { ...sep.cuts, [n]: cutsOf(sep, n).filter((_, x) => x !== k) } }) : undefined} />)}
              <button type="button" onClick={() => set({ ...sep, cuts: { ...sep.cuts, [n]: [...cutsOf(sep, n), blankPart] } })} className="min-h-11 text-sm font-medium text-sky-700 underline">+ Add slice</button></>}
          </div>); })}
        {out != null && <p aria-live="polite" className={`text-sm ${i.weight != null && out > Number(i.weight) ? 'font-semibold text-red-700' : 'text-slate-600'}`}>{out.toFixed(3)} ct{i.weight != null ? ` of ${i.weight} ct · loss ${lossText(Number(i.weight), out)}` : ''}</p>}
      </section>
    </>);
}

/** `reason`: an admin enters it for the laser (kept in the log) */
export default function Send({ job, laser, pieces, done, reason }: { job: LaserJob; laser: Laser; /** the lot: one chocolate, or the blocks still at the laser */ pieces: LaserInput[]; done: () => void; reason?: string }) {
  const [name] = useLotTexts([laserLot(job, pieces)]);
  const { floor, fresh } = useFloor(); const { person, boot } = useSession(); const { gate, pinEl } = usePinGate();
  const choc = pieces.find((i) => i.piece_type === 'chocolate') ?? null;
  const batch = choc ? floor?.batches?.find((b) => b.last_cycle?.chocolate?.id === choc.piece_id) ?? null : null;
  const [ver] = useState(() => layoutVer(batch ?? choc));   // the piece numbers this form was opened with (0153)
  const DK = verKey(`laser-send:${choc?.id ?? job.id}`, { layout_version: ver }); const [sid] = useState(() => uuid()); const [pktId] = useState(() => uuid());
  const [works, setWorks] = useDraftState<Record<string, Work>>(DK, 'works', () => Object.fromEntries(pieces.map((i) => [i.id, startWork(job, i)])));
  const [photos, setPhotos] = useDraftState<PhotoRef[]>(DK, 'photos', []); const [dest, setDest] = useDraftState<To | null>(DK, 'dest', null);
  const [toPick, setTo] = useDraftState(DK, 'to', ''); const [side, setSide] = useDraftState<Side>(DK, 'side', 'growth'); const [per, setPer] = useDraftState<Record<number, Side>>(DK, 'per', {});
  const [pkt, setPkt] = useDraftState(DK, 'pkt', true); const [err, setErr] = useState<string | null>(null);
  const workers = staffFor(boot, ['polish']); const to = pickedOr(workers, toPick);
  // wait for the floor before height entry: the job's own cell list can still hold pieces that left the batch
  if (choc && !batch && !fresh) return <Loading text="Loading the pieces…" />;
  const prev = batch?.now_heights ?? batch?.last_cycle?.final_heights ?? {};
  const places = batch?.cells.length ? batch.cells : (choc?.cells ?? []).map((c, k) => ({ cell_no: c.cell_no, row: Math.floor(k / 6), col: k % 6 }));
  const cells: SepCell[] = places.map(({ cell_no: n }) => { const c = choc?.cells?.find((x) => x.cell_no === n); return { cell_no: n, before: Number(prev[String(n)] ?? c?.height ?? 0) || null, seed: c?.seed_on !== false }; });
  const w = (i: LaserInput) => works[i.id] ?? startWork(job, i); const setW = (i: LaserInput, v: Work) => { setErr(null); setWorks((s) => ({ ...s, [i.id]: v })); };
  const lot = pieces.filter((i) => inLot(i, w(i))).map((i) => ({ i, w: w(i), cells }));
  const cw = choc ? w(choc) : null; const sepNow = cw?.kind === 'separate';
  const no = whyNotPolish(job, lot, !!batch?.last_cycle?.chocolate?.faced); const block = no && !(reason && !(cw?.kind === 'whole')) ? no : null;
  const to2: To | null = block && dest === 'polish' ? null : dest;
  const out = lot.reduce((a, x) => a + (workWeight(job, x.w, cells) ?? 0), 0);
  const count = sepNow ? cells.length : lot.reduce((a, x) => a + Math.max(1, x.w.parts.length), 0);
  const admin = laser.vault_admins?.[0]?.name ?? null;
  // ct off beside height off (0173), once the ct and every height are in
  const rows = lot.flatMap((x) => (x.w.kind === 'separate' ? cells.filter((c) => !x.w.sep.held[c.cell_no]).map((c) => ({ b: Number(beforeOf(x.w.sep, c)), a: Number(x.w.sep.height[c.cell_no]) })) : x.w.kind === 'whole' ? x.w.parts.map((p) => ({ b: Number(p.before), a: Number(p.height) })) : [{ b: 0, a: 0 }]));
  const wi = lot.reduce((a, x) => a + Number(x.i.weight ?? NaN), 0); const full = rows.length > 0 && rows.every((r) => r.a > 0); const heights = full && rows.every((r) => r.b > 0);
  const loss = out > 0 && full && out <= wi ? lossOf({ dept: 'laser', work: job.processes, wi, wo: out, pcs: sepNow ? cells.length : lot.length, ...(heights ? { hb: hRange(rows.map((r) => r.b))?.avg, ha: hRange(rows.map((r) => r.a))?.avg } : {}) }) : null;
  const send = () => {
    const bad = !lot.length ? 'Enter at least one piece.' : lot.map((x) => workProblem(job, { ...x.i, code: peShown(x.i.piece_no, x.i).code }, x.w, cells)).find(Boolean) ?? (!photos.length ? 'Take the group photo: every piece clearly in it.'
      : !to2 ? 'Choose where it goes: Polish or Lab Office Vault.' : to2 === 'polish' && !to ? 'Choose who takes it to polish.' : null);
    setErr(bad); if (bad) return;
    const where = to2 === 'polish' ? staffName(boot, to) ?? 'Polish' : 'Lab Office Vault';
    gate(`Send ${count} pcs · ${out.toFixed(2)} ct to ${where}`, async () => {
      const packet = to2 === 'lab' && sepNow && pkt ? { box_id: pktId, name: `From ${choc!.piece_no}` } : null;
      await act('laser.send', { send_id: sid, job_id: job.id, job_no: job.job_no, dest: to2, to_person: to2 === 'polish' ? to : null, to_name: where, side, piece_sides: sepNow ? sidesPayload(side, per) : {}, photos, count, total: out,
        batch_id: batch?.id ?? null, ...(reason ? { override_reason: reason } : {}), work: lot.map((x) => ({ ...workPayload(job, x.i, x.w, cells, ver), ...(packet ? { packet } : {}) })) }, person!.id, undefined,
        packet ? { ask: 'Print the labels now?', next: [{ label: 'Packet label', href: `/boxes?box=${pktId}&print=label` }, { label: 'Labels of the blocks', href: `/labels?pkt=${pktId}` }] } : undefined, { draft: DK });
      done();
    });
  };
  return (
    <div className="space-y-4" data-kb-context={`${name} · Enter work`}>
      <DraftBar draft={DK} />
      {choc && cw && <div className={`${card} space-y-2`}>
        <p className="text-sm"><PeCode no={choc.piece_no} hint={choc} /> · issued {choc.weight ?? '—'} ct · {piecesText([choc])}</p>
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="What came back">{(['separate', 'whole'] as const).map((k) => (
          <button key={k} type="button" aria-pressed={cw.kind === k} onClick={() => cw.kind !== k && setW(choc, { ...cw, kind: k, parts: startParts(k, choc) })} className={chip(cw.kind === k)}>{k === 'separate' ? 'Separated' : 'Whole chocolate'}</button>))}</div></div>}
      {pieces.length > 1 && <p className="px-1 text-sm text-slate-600">Fill in the pieces that go in this lot. The rest stay at the laser.</p>}
      {choc && cw && sepNow ? (cells.length ? <Separated job={job} i={choc} sep={cw.sep} cells={cells} places={places} set={(sep) => setW(choc, { ...cw, sep })} />
        : <p className="rounded-2xl bg-amber-50 p-4 text-amber-900">The pieces of this chocolate are not loaded. Go back and open the job again.</p>)
        : pieces.map((i) => <PieceWork key={i.id} job={job} i={i} w={w(i)} set={(v) => setW(i, v)} />)}
      <section className={card} aria-label="Group photo"><PhotoInput label="Group photo: every piece clearly in it" kind="laser" value={photos} onChange={(v) => { setErr(null); setPhotos(v); }} required /></section>
      <Dest dest={to2} setDest={(d) => { setErr(null); setDest(d); }} workers={workers} to={to} setTo={setTo} side={side} setSide={setSide} no={block} admin={job.outside ? null : admin}
        cells={sepNow ? cells.filter((c) => !cw!.sep.held[c.cell_no]).map((c) => c.cell_no) : undefined} per={per} setPer={setPer} />
      {to2 === 'polish' && no && <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">Not faced: goes to polish on your reason, which is kept in the log.</p>}
      {to2 === 'lab' && sepNow && <label className={`${card} flex min-h-12 items-center gap-3 font-semibold`}><input type="checkbox" className="h-6 w-6" checked={pkt} onChange={(e) => setPkt(e.target.checked)} />Keep the blocks in one new packet</label>}
      {loss && <section className={`${card} space-y-2`} aria-label="Loss"><LossNote l={loss} /></section>}
      {err && <p className="text-sm font-medium text-red-700" role="alert">{err}</p>}
      <button type="button" onClick={send} className="min-h-14 w-full rounded-2xl bg-slate-900 px-3 py-2 text-lg font-semibold text-white">{to2 === 'polish' ? 'Send to Polish' : to2 === 'lab' ? 'Send to Lab Office Vault' : 'Send'}{lot.length && out ? ` · ${out.toFixed(2)} ct` : ''} · PIN</button>
      {pinEl}
    </div>);
}
