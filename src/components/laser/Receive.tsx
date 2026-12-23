'use client';
import { useDraftState } from '@/lib/drafts';
import { layoutVer, verKey } from '@/lib/layout';
import DraftBar from '@/components/DraftBar';
import { BatchNames, Loading } from '@/components/ui';
import Link from 'next/link';
import { ResultFigure } from '@/components/ResultThumb';
import { useNumKeys } from '@/lib/numkeys';
import { useRef, useState } from 'react';
import Num from '@/components/Num';
import PhotoInput from '@/components/PhotoInput';
import { TwoSignOff, usePinGate } from '@/components/SignOff';
import HeightEntry from '@/components/floor/HeightEntry';
import { act, useFloor } from '@/lib/floor';
import { isOwner, mayAct } from '@/lib/desk';
import { useHandovers } from '@/lib/handover';
import { askWays, ASK_TEXT, otherText, receiveGroups, receivePlan, type RecvWay, wayText } from '@/lib/laserPath';
import { bandFor, refreshLaser, returnerOf, machineLabel, type Laser, type LaserInput, type LaserJob, lossText, parsePasted, photoNumber } from '@/lib/laser';
import { uuid } from '@/lib/outbox';
import { type PhotoRef, savePhoto } from '@/lib/photos';
import { SIDES, type Side, sidesText } from '@/lib/polish';
import { useSession } from '@/lib/session';
import { pickedOr, staffFor, staffName } from '@/lib/staff';
import { PKT_COLS, pktTemplate } from '@/lib/templates';
import { downloadTemplate, readTableFile, rowsByHeader } from '@/lib/xlsx';
import LeanOutput from '@/components/laser/LeanOutput';
import HeightsPaste from '@/components/floor/HeightsPaste';
import { SeedBadge } from '@/components/ui';

type Dim = { weight: string; length: string; width: string; height: string };
const blank: Dim = { weight: '', length: '', width: '', height: '' };
const n = (v: string) => (v === '' ? null : Number(v));
const OP = { facing: 'Facing', pkt: 'Cutting / PKT' } as const;

export default function Receive({ job, laser, done }: { job: LaserJob; laser: Laser; done: () => void }) {
  const { person } = useSession();
  const pending = job.inputs.filter((i) => i.status === 'pending');
  // one main way in per piece (22-12-2026, lib/laserPath); issued with "Separate" ticked, a single chocolate opens its pieces straight away
  const sepIssued = job.operation === 'facing' && !!job.processes?.includes('Separate');
  const chocs = pending.filter((i) => i.piece_type === 'chocolate');
  const [pick, setPick] = useState<{ way: RecvWay; ids: string[] } | null>(() => (sepIssued && chocs.length === 1 ? { way: 'separate', ids: [chocs[0].id] } : null));
  const picked = pick ? pending.filter((i) => pick.ids.includes(i.id)) : []; const sel = picked[0]; const way = sel ? pick!.way : null;
  const open = (w2: RecvWay, i: LaserInput) => { setPick({ way: w2, ids: [i.id] }); window.scrollTo({ top: 0 }); };
  const groups = job.operation === 'facing' ? receiveGroups(job, pending) : [];
  const plan = sel ? receivePlan(job, sel) : null;
  // the person who accepted the lot brings it back (0150), else the one named at issue
  const form: LaserJob = { ...job, to: returnerOf(laser, job) };
  const [cancel, setCancel] = useState(''); const [askCancel, setAskCancel] = useState(false);
  const { gate, pinEl } = usePinGate();
  // not yet confirmed by the laser person on their phone (owner 11-12-2026): nothing can come back before that
  const { waiting } = useHandovers(); const w = waiting(job.id);
  // the owner only looks, also when a job is opened by its link (22-12-2026)
  const { can: canP, boot } = useSession(); const can = (k: string) => mayAct(person?.role, isOwner(person, boot), k) && canP(k); const isSup = !!person && can('laser.supervise');
  // laser busy (owner 19-12-2026, 0132): unused pieces wait in the Lab Office Vault ("Reserved for Laser"); the job stays open
  const vault = laser.vault?.[job.id]; const inVault = (vault?.in_vault ?? 0) > 0; const vaultWait = (vault?.pending ?? 0) > 0;
  const canRecv = can('laser.receive') && !w && !inVault && !vaultWait;
  return (
    <main className="mx-auto w-full max-w-2xl space-y-4 px-4 pb-6 pt-4">
      <div className="flex items-center gap-3">
        <button onClick={() => (sel ? setPick(null) : done())} className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl text-slate-600 hover:bg-slate-100" aria-label="Back">←</button>
        <div><h1 className="text-2xl font-bold tracking-tight"><BatchNames names={job.inputs} fallback={`Receive ${job.job_no ?? '(new job)'}`} /></h1>
          <p className="text-sm text-slate-500">Receive · {job.processes?.length ? job.processes.join(' + ') : OP[job.operation]} · {job.to}{job.outside ? ' (outside party)' : ''}{laser.job_machines?.[job.id]?.length ? ` · on ${machineLabel(laser.job_machines[job.id])}` : ''} · {pending.length} pending{job.job_no ? ` · ${job.job_no}` : ''}</p></div>
        <Link href={`/challan?type=laser&ids=${job.id}&back=/laser`} className="press ml-auto shrink-0 rounded-xl bg-white px-3 py-2 text-sm font-semibold text-sky-700 shadow-sm ring-1 ring-slate-900/5">Challan</Link>
      </div>
      {/* the cycle result photo of the lot issued to the laser, right on the job (owner 20-12-2026) */}
      {[...new Set(job.inputs.filter((i) => i.piece_type === 'chocolate').map((i) => i.piece_id))].slice(0, 3).map((id) =>
        <ResultFigure key={id} kind="chocolate" id={id} label={job.inputs.find((i) => i.piece_id === id)?.code ?? job.job_no ?? 'Chocolate'} />)}
      {w ? <p role="status" className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">{w.status === 'rejected' ? <><b>Not accepted by the laser.</b> The sender has it back to send again or recall.</> : <><b>Waiting for the laser to accept.</b> Any laser operator can accept it with their PIN. Receive opens after that.</>}</p>
        : vaultWait ? <p role="status" className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900"><b>Waiting for Lab Office approval</b> of {vault!.pending} unused pc{vault!.pending === 1 ? '' : 's'} sent back to the vault.</p>
        : inVault ? <div className="grid gap-2 rounded-2xl bg-sky-50 p-3 text-sm text-sky-900"><p><b>{vault!.in_vault} pc{vault!.in_vault === 1 ? '' : 's'} in the Lab Office Vault</b> (reserved for this job). Take them back when a machine is free.</p>
            {can('laser.receive') && <button className="press h-12 rounded-xl bg-sky-700 font-semibold text-white" onClick={() => gate('Withdraw from Lab Office Vault', async () => {
              await act('laser.vault_withdraw', { job_id: job.id, job_no: job.job_no }, person!.id); void refreshLaser(true); })}>Withdraw from vault · Laser PIN</button>}</div>
        : !canRecv && <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">You can see this job but not receive it.</p>}
      {canRecv && !sel && groups.map((g) => (g.main === 'table'
        // several faced blocks: one table, one PIN
        ? <section key="table" className="space-y-3" aria-label="Pieces back">
            <Facing job={form} inputs={g.pieces} done={done} />
            <details className="text-center"><summary className="min-h-11 cursor-pointer py-2.5 text-sm font-medium text-slate-600 underline">{otherText('table', 'quick')}</summary>
              <div className="space-y-2 pt-1">{g.pieces.map((i) => <PieceCard key={i.id} i={i} title="Count and total ct" hint="With one group photo" onClick={() => open('quick', i)} />)}</div></details>
          </section>
        : <section key={`${g.main}-${g.pieces[0].piece_type}`} className="space-y-2" aria-label="Pieces to receive">
            {g.pieces.length > 1 && <p className="px-1 text-sm font-semibold text-slate-700">Tap each piece as it comes back</p>}
            {g.pieces.map((i) => { const t = wayText(g.main, job, i); return <PieceCard key={i.id} i={i} {...t} onClick={() => open(g.main, i)} />; })}
          </section>))}
      {canRecv && sel && way === 'ask' && (
        <section className="space-y-2" aria-label="What came back?">
          <h2 className="text-lg font-semibold">What came back? <span className="text-sm font-normal text-slate-600">{sel.code ?? sel.piece_no}</span></h2>
          {askWays(sel).map((x) => <button key={x} onClick={() => open(x, sel)} className="press flex min-h-16 w-full items-center justify-between gap-3 rounded-2xl border border-slate-300 bg-white p-3 text-left font-semibold">{ASK_TEXT[x]}<span aria-hidden>→</span></button>)}
        </section>)}
      {canRecv && sel && way === 'quick' && <LeanOutput key={sel.id} job={form} inp={sel} done={() => setPick(null)} />}
      {canRecv && sel && way === 'table' && <Facing key={sel.id} job={form} inputs={[sel]} asIssued done={() => setPick(null)} />}
      {canRecv && sel && way === 'separate' && job.operation === 'facing' && <Separate job={form} inp={sel} done={() => setPick(null)} />}
      {canRecv && job.operation === 'pkt' && !sel && (
        <ul className="space-y-2">{pending.map((i) => (
          <li key={i.id}><button onClick={() => open(i.piece_type === 'chocolate' ? 'separate' : 'cut', i)} className="flex min-h-16 w-full items-center justify-between rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-sm">
            <span><b>{i.code}</b> {i.piece_no}<span className="block text-xs text-slate-500">{i.piece_type === 'chocolate' ? `Chocolate → blocks · ${i.cells?.length ?? '?'} cells` : i.has_seed ? 'Block with seed → remove seed or cut' : i.has_seed === false ? 'Block → cut in 2 or slices' : 'Block'} · {i.weight} ct</span></span><span>→</span></button></li>))}</ul>)}
      {sel && job.operation === 'pkt' && sel.piece_type === 'chocolate' && <PktChocolate job={form} inp={sel} laser={laser} done={() => setPick(null)} />}
      {sel && way === 'cut' && <PktBlock key={sel.id} job={form} inp={sel} laser={laser} done={() => setPick(null)} />}
      {canRecv && sel && job.operation === 'facing' && way !== 'ask' && plan?.other && way === plan.main && (
        <button onClick={() => open(plan.other!, sel)} className="min-h-11 w-full text-sm font-medium text-slate-600 underline">{otherText(plan.main, plan.other)}</button>)}
      {canRecv && !sel && pending.length > 0 && (
        <button className="min-h-12 w-full px-3 py-2 rounded-xl border border-slate-300 font-medium text-slate-700" onClick={() => gate('Return unused stock to Lab Office', async () => {
          await act('laser.vault_return', { id: uuid(), job_id: job.id, job_no: job.job_no, to_person: laser.vault_admins?.[0]?.id ?? null }, person!.id); void refreshLaser(true); })}>
          Return unused stock to Lab Office{laser.vault_admins?.[0] ? ` · ${laser.vault_admins[0].name} approves` : ''}</button>)}
      {isSup && !sel && pending.length > 0 && (askCancel
        ? <div className="flex gap-2"><input className="h-12 flex-1 rounded-xl border border-red-300 px-3" placeholder="Why cancel?" value={cancel} onChange={(e) => setCancel(e.target.value)} />
            <button disabled={!cancel.trim()} className="h-12 rounded-xl bg-red-600 px-4 font-semibold text-white disabled:opacity-40"
              onClick={() => gate(`Cancel ${job.job_no ?? 'job'}`, async () => { await act('laser.cancel', { job_id: job.id, reason: cancel.trim() }, person!.id); done(); })}>Cancel job</button></div>
        : <button onClick={() => setAskCancel(true)} className="h-12 w-full rounded-xl border border-red-300 text-red-700">Cancel pending pieces (supervisor)</button>)}
      {pinEl}
    </main>
  );
}

/** the one card of a piece: what to enter, on which piece */
function PieceCard({ i, title, hint, onClick }: { i: LaserInput; title: string; hint: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="press flex min-h-16 w-full items-center justify-between gap-3 rounded-2xl border-2 border-sky-200 bg-sky-50 p-3 text-left text-slate-900">
      <span className="min-w-0"><span className="block text-base font-semibold">{title}</span>
        <span className="block text-sm"><b>{i.code}</b> {i.piece_no} · {i.weight ?? '—'} ct{i.cells?.length ? ` · ${i.cells.length} pcs` : ''} <SeedBadge attached={i.piece_type === 'chocolate' ? true : i.has_seed} /></span>
        <span className="block text-xs text-slate-600">{hint}</span></span><span aria-hidden>→</span></button>);
}

/** ct and size per piece. asIssued: one piece that came back as it was, so its issued numbers are filled in to check */
function Facing({ job, inputs, done, asIssued }: { job: LaserJob; inputs: LaserInput[]; done: () => void; asIssued?: boolean }) {
  const DK = asIssued ? `laser-facing:${job.id}:${inputs[0].id}` : `laser-facing:${job.id}`;   // form draft on this phone (owner 16-12-2026)
  const { person } = useSession();
  const start = (i: LaserInput): Dim => ({ length: String(i.length ?? ''), width: String(i.width ?? ''), weight: asIssued ? String(i.weight ?? '') : '', height: asIssued ? String(i.height ?? '') : '' });
  const [rows, setRows] = useDraftState<Record<string, Dim>>(DK, 'rows', () => Object.fromEntries(inputs.map((i) => [i.id, start(i)])));
  const [photos, setPhotos] = useDraftState<PhotoRef[]>(DK, 'photos', []); const [signing, setSigning] = useState(false); const [err, setErr] = useState<string | null>(null);
  const filled = inputs.filter((i) => rows[i.id]?.weight);
  // a piece can be issued with no weight of its own (separate pieces weighed only together at end cycle): no loss check for it
  const known = filled.filter((i) => i.weight != null), unknown = filled.length - known.length;
  const inW = known.reduce((s, i) => s + Number(i.weight), 0), outW = filled.reduce((s, i) => s + Number(rows[i.id].weight), 0);
  const knownOutW = known.reduce((s, i) => s + Number(rows[i.id].weight), 0);
  const go = () => {
    setErr(null);
    if (!filled.length) return setErr('Enter the weight of at least one piece.');
    const grew = known.find((i) => Number(rows[i.id].weight) > Number(i.weight));
    if (grew) return setErr(`${grew.code ?? grew.piece_no}: weight cannot be more than issued (${grew.weight} ct).`);
    const taller = filled.find((i) => Number(i.height ?? 0) > 0 && (n(rows[i.id].height) ?? 0) > Number(i.height));
    if (taller) return setErr(`${taller.code ?? taller.piece_no}: height cannot be more than issued (${taller.height} mm). The laser cannot add height.`);
    setSigning(true);
  };
  return (
    <div className="space-y-3" data-kb-context={`${job.job_no ?? 'Laser'} · Receive`}>
      <DraftBar draft={DK} />
      {inputs.map((i) => {
        const r = rows[i.id] ?? start(i); const lw = (n(r.length) ?? 0) > Number(i.length ?? 0) || (n(r.width) ?? 0) > Number(i.width ?? 0);
        return (
          <section key={i.id} className="rounded-2xl bg-white p-3 shadow-sm">
            <div className="mb-2 text-sm"><b>{i.code}</b> {i.piece_no} · issued {i.weight ?? '—'} ct · {i.length}×{i.width}×{i.height}</div>
            <div className="grid grid-cols-4 gap-2">
              {(['weight', 'length', 'width', 'height'] as const).map((k) => <Num key={k} label={k === 'weight' ? 'Ct' : k[0].toUpperCase()} ariaLabel={`${i.code ?? i.piece_no} ${k === 'weight' ? 'weight (ct)' : `${k} (mm)`}`} value={r[k]} onChange={(v) => setRows((s) => ({ ...s, [i.id]: { ...(s[i.id] ?? start(i)), [k]: v } }))} />)}
            </div>
            {r.weight && i.weight == null && <p className="mt-1 text-xs text-slate-600">No issued weight recorded for this piece{lw ? ' · L/W grew, please check' : ''}</p>}
            {r.weight && i.weight != null && <p className={`mt-1 text-xs ${Number(r.weight) > Number(i.weight) ? 'font-semibold text-red-600' : 'text-slate-600'}`}>Loss {lossText(Number(i.weight), Number(r.weight))}{lw ? ' · L/W grew, please check' : ''}</p>}
          </section>);
      })}
      <PhotoInput label="Photos (optional)" kind="laser" value={photos} onChange={setPhotos} />
      <div className="rounded-2xl bg-slate-900 p-3 text-white">{unknown ? <>Total {outW.toFixed(3)} ct{known.length ? <> · loss {lossText(inW, knownOutW)} on {known.length} pcs with an issued weight</> : ''}</> : <>Total {outW.toFixed(3)} / {inW.toFixed(3)} ct · loss {lossText(inW, outW)}</>}</div>
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <button onClick={go} className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white">Receive {filled.length} pcs · sign with PIN</button>
      {signing && <TwoSignOff first={job.outside ? undefined : { title: 'Returned by (laser)', suggest: job.to, allowedRoles: ['laser'] }} second={{ title: 'Received by (lab)' }} onCancel={() => setSigning(false)} onSigned={async (ret) => {
        await act('laser.receive_facing', { job_id: job.id, returned_by: ret?.id ?? null, photos, rows: filled.map((i) => ({ input_id: i.id, weight: Number(rows[i.id].weight), length: n(rows[i.id].length), width: n(rows[i.id].width), height: n(rows[i.id].height) })) }, person!.id, undefined, undefined, { draft: DK });
        done();
      }} />}
    </div>
  );
}

/** A batch chocolate (not final) comes back separated (owner 03/05-12-2026): each piece keeps its seed / block number and goes on to polish
 * and the next cycle. Height per piece, one at a time; a cracked / unsuited piece can be held. Total weight of all pieces together. */
function Separate({ job, inp, done }: { job: LaserJob; inp: LaserInput; done: () => void }) {
  const { floor, fresh } = useFloor(); const batch = floor?.batches?.find((b) => b.last_cycle?.chocolate?.id === inp.piece_id) ?? null;
  const [ver] = useState(() => layoutVer(batch ?? inp));   // the piece numbers this form was opened with (0153)
  const DK = verKey(`laser-separate:${inp.id}`, { layout_version: ver });   // form draft on this phone (owner 16-12-2026)
  const { person, boot, can } = useSession();
  // owner 05-12-2026: after side DLC / separate + facing, the pieces often go straight from the laser to polish (growth side), then back to the lab
  const [next, setNext] = useDraftState<'lab' | 'polish'>(DK, 'next', 'lab'); const [side, setSide] = useDraftState<Side>(DK, 'side', 'growth');
  const [pside, setPside] = useDraftState<Record<number, Side>>(DK, 'pside', {}); const [toPick, setTo] = useDraftState(DK, 'to', ''); const [other, setOther] = useDraftState(DK, 'other', false);
  // owner 15-12-2026: the separated blocks are kept together in one plastic packet (PKT-n), made with the receive
  const [pkt, setPkt] = useDraftState(DK, 'pkt', true); const [pktName, setPktName] = useDraftState(DK, 'pktName', ''); const [pktId] = useState(() => uuid());
  // owner 19-12-2026: pieces going on to polish are taken by a polish person only (the owner never)
  const workers = staffFor(boot, ['polish']); const to = pickedOr(workers, toPick);   // the whole site's, not only who may sign in on this phone (0149)
  const base = batch?.cells.length ? batch.cells : (inp.cells ?? []).map((c, k) => ({ cell_no: c.cell_no, row: Math.floor(k / 6), col: k % 6 }));
  // a final chocolate's batch is finished and not on the floor list: its cells carry the heights (were shown as 0.00 mm)
  const prev = batch?.now_heights ?? batch?.last_cycle?.final_heights ?? Object.fromEntries((inp.cells ?? []).filter((c) => c.height != null).map((c) => [String(c.cell_no), Number(c.height)]));
  const [h, setH] = useDraftState<Record<string, string>>(DK, 'h', {}); const [held, setHeld] = useDraftState<Record<number, string>>(DK, 'held', {});
  // each piece is weighed (owner 11-12-2026: the weight of every piece is taken; the total is their sum, was one total weight)
  const [wts, setWts] = useDraftState<Record<number, string>>(DK, 'wts', {}); const [photos, setPhotos] = useDraftState<PhotoRef[]>(DK, 'photos', []); const [signing, setSigning] = useState(false); const [err, setErr] = useState<string | null>(null);
  // Separate + Slice ticked together at issue (owner 07-12-2026): per piece the block that continues + the seed(s) sliced off it
  const slicing = !!job.processes?.includes('Slice');
  const [blk, setBlk] = useDraftState<Record<number, Dim>>(DK, 'blk', {}); const [cuts, setCuts] = useDraftState<Record<number, Dim[]>>(DK, 'cuts', {});
  const blockOf = (c: number) => blk[c] ?? blank; const seedsOf = (c: number) => cuts[c] ?? [blank];
  const setBlock = (c: number, k: keyof Dim, v: string) => setBlk((m) => ({ ...m, [c]: { ...blockOf(c), [k]: v } }));
  const setSeed = (c: number, j: number, k: keyof Dim, v: string) => setCuts((m) => ({ ...m, [c]: seedsOf(c).map((d, x) => (x === j ? { ...d, [k]: v } : d)) }));
  const pieceCt = (c: number) => (Number(blockOf(c).weight) || 0) + seedsOf(c).reduce((a, d) => a + (Number(d.weight) || 0), 0);
  // wait for the floor before height entry: the job's own cell list still holds the held cells, so a height typed
  // before the batch's cells arrive would land on the wrong piece (replay 07-12-2026)
  if (!batch && !fresh) return <Loading text="Loading the pieces…" />;
  if (!base.length) return <p className="rounded-2xl bg-amber-50 p-4 text-amber-900">This job was issued offline. Connect once to load the chocolate&apos;s pieces, then receive.</p>;
  const missing = base.filter((c) => !held[c.cell_no] && !(Number(h[String(c.cell_no)]) > 0));
  const going = base.filter((c) => !held[c.cell_no]);
  // every piece that came back is weighed, a held one too (it is back in the lab: not lost at the laser)
  const outTotal = slicing ? going.reduce((a, c) => a + pieceCt(c.cell_no), 0) : base.reduce((a, c) => a + (Number(wts[c.cell_no]) || 0), 0);
  const go = () => {
    setErr(null);
    if (missing.length) return setErr(`Enter the height of piece ${missing.map((c) => c.cell_no).join(', ')}, or hold it.`);
    // the laser only takes material off (owner 07-12-2026)
    const up = going.filter((c) => { const st = Number(prev[String(c.cell_no)] ?? 0); return st > 0 && Number(h[String(c.cell_no)]) > st; });
    if (up.length) return setErr(`Piece ${up.map((c) => c.cell_no).join(', ')}: height after laser is more than before. The laser cannot add height: measure again.`);
    if (slicing) {
      const noBlock = going.filter((c) => !(Number(blockOf(c.cell_no).weight) > 0));
      if (noBlock.length) return setErr(`Enter the block weight of piece ${noBlock.map((c) => c.cell_no).join(', ')}.`);
      const noSeed = going.filter((c) => seedsOf(c.cell_no).some((d) => !(Number(d.weight) > 0)));
      if (noSeed.length) return setErr(`Enter the weight of every seed sliced off piece ${noSeed.map((c) => c.cell_no).join(', ')} (or remove the empty seed).`);
    } else {
      const noW = base.filter((c) => !(Number(wts[c.cell_no]) > 0));
      if (noW.length) return setErr(`Enter the weight of piece ${noW.map((c) => c.cell_no).join(', ')}.`);
    }
    if (outTotal > Number(inp.weight ?? Infinity)) return setErr(`Total weight cannot be more than issued (${inp.weight} ct).`);
    if (next === 'polish' && !to) return setErr('Choose who takes the pieces to polish.');
    setSigning(true);
  };
  const eff = (c: number) => pside[c] ?? side;
  const sendPolish = async () => {
    const list = going; const toName = staffName(boot, to);
    const view = { batch_no: inp.batch_no ?? batch?.batch_no ?? null, to: toName, pieces: list.map((c) => ({ cell_no: c.cell_no, type: 'block', piece_id: null, no: null, code: null,
      side: eff(c.cell_no), before: Number(h[String(c.cell_no)]) || null, after: null, held: false, reason: null })) };
    await act('polish.issue', { job_id: uuid(), side, issued_to: to, notes: 'Straight from the laser', count: list.length, summary: sidesText(list.map((c) => eff(c.cell_no))), view,
      batch_id: batch!.id, layout_version: ver, batch_no: view.batch_no, cells: [], from_laser_job: job.id,
      piece_sides: Object.fromEntries(list.filter((c) => eff(c.cell_no) !== side).map((c) => [String(c.cell_no), eff(c.cell_no)])) }, person!.id);
  };
  return (
    <div className="space-y-4" data-kb-context={`${job.job_no ?? 'Laser'} · ${inp.code ?? inp.piece_no}`}>
      <DraftBar draft={DK} />
      <div className="rounded-2xl bg-white p-3 text-sm shadow-sm"><b>{inp.code}</b> {inp.piece_no} · batch {inp.batch_no ?? batch?.batch_no ?? '—'} · issued {inp.weight} ct · {base.length} pcs</div>
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        {/* paste / upload all heights at once (owner 21-12-2026): 30 separated blocks in seconds; the "laser cannot add height" check still runs */}
        <HeightsPaste className="mb-3" cellNos={going.map((c) => c.cell_no)} onFill={(v) => setH((s) => ({ ...s, ...v }))} />
        <HeightEntry cells={base} start={(n) => Number(prev[String(n)] ?? 0)} values={h} label="piece" what="Height after laser" noGrow="The laser"
          onChange={(n, v) => setH((s) => ({ ...s, [String(n)]: v }))}
          held={held} onHold={(n, r) => setHeld((s) => { const c = { ...s }; if (r) c[n] = r; else delete c[n]; return c; })} />
      </section>
      {slicing && <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm" aria-label="Block and seeds">
        <div><h3 className="font-semibold">Block and sliced seeds</h3>
          <p className="text-xs text-slate-500">Separate + Slice: for each piece, the block that goes on (keeps its number) and the seed(s) sliced off (new seed numbers). Piece = block + seeds.</p></div>
        {going.map((c) => (
          <div key={c.cell_no} className="space-y-2 rounded-xl border border-slate-200 p-3" aria-label={`Piece ${c.cell_no}`}>
            <div className="flex items-baseline justify-between text-sm"><b>Piece {c.cell_no}</b><span className="text-slate-600">piece {pieceCt(c.cell_no) ? `${pieceCt(c.cell_no).toFixed(3)} ct` : '—'}</span></div>
            <DimRow title="Block · continues" sub={`H ${h[String(c.cell_no)] || '—'} mm (above)`} d={blockOf(c.cell_no)} noH name={`Block piece ${c.cell_no}`} set={(k, v) => setBlock(c.cell_no, k, v)} />
            {seedsOf(c.cell_no).map((d, j) => (
              <DimRow key={j} title={`Seed ${j + 1} · new S…`} d={d} name={`Seed ${j + 1} piece ${c.cell_no}`} set={(k, v) => setSeed(c.cell_no, j, k, v)}
                onRemove={() => setCuts((m) => ({ ...m, [c.cell_no]: seedsOf(c.cell_no).filter((_, x) => x !== j) }))} />))}
            <button type="button" onClick={() => setCuts((m) => ({ ...m, [c.cell_no]: [...seedsOf(c.cell_no), blank] }))}
              className="min-h-11 text-sm font-medium text-sky-700 underline">+ Add seed</button>
          </div>))}
        <p className="text-sm font-semibold" aria-live="polite">Total {outTotal ? outTotal.toFixed(3) : '—'} ct · blocks {going.reduce((a, c) => a + (Number(blockOf(c.cell_no).weight) || 0), 0).toFixed(3)} ct · {going.reduce((a, c) => a + seedsOf(c.cell_no).length, 0)} new seeds
          {outTotal > 0 && <span className={`block text-xs font-normal ${outTotal > Number(inp.weight) ? 'font-semibold text-red-600' : 'text-slate-600'}`}>Loss {lossText(Number(inp.weight), outTotal)}</span>}</p>
      </section>}
      {!slicing && <section className="rounded-2xl bg-white p-4 shadow-sm" aria-label="Weight of each piece">
        <h3 className="mb-2 font-semibold">Weight of each piece</h3>
        <div className="grid grid-cols-3 gap-2">{base.map((c) => (
          <Num key={c.cell_no} label={`Piece ${c.cell_no}${held[c.cell_no] ? ' · held' : ''}`} ariaLabel={`Piece ${c.cell_no} weight (ct)`} unit="ct" value={wts[c.cell_no] ?? ''}
            onChange={(v) => setWts((s) => ({ ...s, [c.cell_no]: v }))} />))}</div>
        <p className="mt-2 text-sm font-semibold" aria-live="polite">Total {outTotal ? outTotal.toFixed(3) : '—'} ct · {base.filter((c) => Number(wts[c.cell_no]) > 0).length} of {base.length} weighed
          {outTotal > 0 && <span className={`block text-xs font-normal ${outTotal > Number(inp.weight) ? 'font-semibold text-red-600' : 'text-slate-600'}`}>Loss {lossText(Number(inp.weight), outTotal)}</span>}</p>
      </section>}
      <PhotoInput label="Photos (optional)" kind="laser" value={photos} onChange={setPhotos} />
      {batch && can('polish.work') && <section className="rounded-2xl bg-white p-4 shadow-sm" aria-label="After the laser">
        <h3 className="mb-2 font-semibold">After the laser</h3>
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="After the laser">
          {([['lab', 'Back to the lab', 'next cycle or polish later'], ['polish', 'Straight to polish', 'laser → polish → lab']] as const).map(([v, l, hint]) => (
            <button key={v} type="button" aria-pressed={next === v} onClick={() => setNext(v)}
              className={`min-h-16 rounded-xl border-2 px-3 py-2 text-left ${next === v ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white'}`}>
              <span className="block font-semibold">{l}</span><span className={`block text-xs ${next === v ? 'text-slate-300' : 'text-slate-500'}`}>{hint}</span></button>))}
        </div>
        {next === 'polish' && <div className="mt-3 space-y-3">
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="Polish side">{SIDES.map((x) => (
            <button key={x.v} type="button" aria-pressed={side === x.v} onClick={() => { setSide(x.v); setPside({}); }}
              className={`min-h-14 rounded-xl border-2 px-2 py-1.5 text-left ${side === x.v ? 'border-sky-600 bg-sky-50' : 'border-slate-200 bg-white'}`}>
              <span className="block text-sm font-semibold">{x.label}</span><span className="block text-[11px] leading-tight text-slate-500">{x.hint}</span></button>))}</div>
          <button type="button" onClick={() => setOther((o) => !o)} className="text-sm font-medium text-sky-700 underline" aria-expanded={other}>A piece needs a different side</button>
          {other && <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200" aria-label="Side per piece">{going.map((c) => (
            <li key={c.cell_no} className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm"><span>Piece {c.cell_no}</span>
              <span className="flex overflow-hidden rounded-lg border border-slate-200" role="group" aria-label={`Side for piece ${c.cell_no}`}>{SIDES.map((x) => (
                <button key={x.v} type="button" aria-pressed={eff(c.cell_no) === x.v} onClick={() => setPside((m) => { const n2 = { ...m }; if (x.v === side) delete n2[c.cell_no]; else n2[c.cell_no] = x.v; return n2; })}
                  className={`h-9 px-2 text-xs font-semibold ${eff(c.cell_no) === x.v ? (x.v === side ? 'bg-slate-900 text-white' : 'bg-amber-700 text-white') : 'bg-white text-slate-600'}`}>
                  {x.v === 'growth' ? 'Growth' : x.v === 'seed' ? 'Seed' : 'Both'}</button>))}</span></li>))}</ul>}
          <select className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Given to (polish)">
            <option value="">{workers.length ? 'Given to (polish)…' : 'No active polish person: add one in Admin → People'}</option>
            {workers.map((o) => <option key={o.id} value={o.id}>{o.name}{o.role === 'polish' ? ' · polish' : ''}</option>)}
          </select>
          <p className="text-sm font-semibold" aria-live="polite">{going.length} pcs to polish · {sidesText(going.map((c) => eff(c.cell_no)))}{Object.keys(held).length ? ` · ${Object.keys(held).length} on hold stay in the lab` : ''}</p>
        </div>}
      </section>}
      {next === 'lab' && going.length > 0 && <section className="space-y-2 rounded-2xl bg-white p-4 shadow-sm" aria-label="Packet">
        <label className="flex min-h-12 items-center gap-3 text-base font-semibold"><input type="checkbox" className="h-6 w-6" checked={pkt} onChange={(e) => setPkt(e.target.checked)} />
          Keep the {going.length} blocks in a new packet</label>
        {pkt && <>
          <input className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3" value={pktName} onChange={(e) => setPktName(e.target.value)}
            placeholder={`Packet name (or: From ${inp.piece_no})`} aria-label="Packet name" />
          <p className="text-xs text-slate-600">The packet gets a number (PKT-…) and one label: scanning it lists every block with its weight. Each block keeps its own barcode label. A block leaves the packet by itself when it is issued or goes back into a machine.</p>
        </>}
      </section>}
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <button onClick={go} className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white">{next === 'polish' ? `Receive & send ${going.length} pcs to polish` : `Receive ${going.length} pcs`}{Object.keys(held).length ? ` · ${Object.keys(held).length} on hold` : ''} · sign with PIN</button>
      {signing && <TwoSignOff first={job.outside ? undefined : { title: 'Returned by (laser)', suggest: job.to, allowedRoles: ['laser'] }} second={{ title: 'Received by (lab)' }} onCancel={() => setSigning(false)} onSigned={async (ret) => {
        const packet = next === 'lab' && pkt && going.length ? { box_id: pktId, name: pktName.trim() || `From ${inp.piece_no}` } : null;
        await act('laser.receive_separate', { job_id: job.id, input_id: inp.id, layout_version: ver, batch_id: batch?.id ?? null, returned_by: ret?.id ?? null, photos, total_weight: outTotal, packet,
          continuing_weight: slicing ? going.reduce((a, c) => a + Number(blockOf(c.cell_no).weight), 0)
            : going.length < base.length ? going.reduce((a, c) => a + (Number(wts[c.cell_no]) || 0), 0) : null,  // held pieces leave the batch
          rows: base.map((c) => (held[c.cell_no] ? { cell_no: c.cell_no, hold: true, reason: held[c.cell_no], ...(!slicing && Number(wts[c.cell_no]) > 0 ? { weight: Number(wts[c.cell_no]) } : {}) }
            : !slicing ? { cell_no: c.cell_no, height: Number(h[String(c.cell_no)]), weight: Number(wts[c.cell_no]) }
            : { cell_no: c.cell_no, height: Number(h[String(c.cell_no)]), weight: Number(blockOf(c.cell_no).weight), length: n(blockOf(c.cell_no).length), width: n(blockOf(c.cell_no).width),
                slices: seedsOf(c.cell_no).map((d) => ({ weight: Number(d.weight), length: n(d.length), width: n(d.width), height: n(d.height) })) })) }, person!.id, undefined,
          // the labels: one for the packet, one per block (the block numbers are known once it is synced)
          packet ? { ask: 'Print the labels now?', next: [{ label: 'Packet label', href: `/boxes?box=${pktId}&print=label` }, { label: `Labels of the ${going.length} blocks`, href: `/labels?pkt=${pktId}` }] } : undefined, { draft: DK });
        if (next === 'polish' && batch && going.length) await sendPolish();   // queued after the receive, so the server applies them in order
        done();
      }} />}
    </div>);
}

/** one line of ct / L / W (/ H) for a block or a sliced seed; decimal keypad, labelled for screen readers */
function DimRow({ title, sub, d, set, name, noH, onRemove }: { title: string; sub?: string; d: Dim; set: (k: keyof Dim, v: string) => void; name: string; noH?: boolean; onRemove?: () => void }) {
  const nk = useNumKeys();
  const f: [keyof Dim, string][] = [['weight', 'ct'], ['length', 'L mm'], ['width', 'W mm'], ...(noH ? [] : [['height', 'H mm']] as [keyof Dim, string][])];
  const label = { weight: 'ct', length: 'length', width: 'width', height: 'height' } as const;
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs"><span className="font-semibold text-slate-700">{title}{sub && <span className="font-normal text-slate-500"> · {sub}</span>}</span>
        {onRemove && <button type="button" onClick={onRemove} className="min-h-9 px-2 font-medium text-red-600" aria-label={`Remove ${name}`}>Remove</button>}</div>
      <div className={`grid gap-1.5 ${noH ? 'grid-cols-3' : 'grid-cols-4'}`}>{f.map(([k, ph]) => (
        <input key={k} {...nk} placeholder={ph} aria-label={`${name} ${label[k]}`} value={d[k]} onChange={(e) => set(k, e.target.value.replace(',', '.'))}
          className="h-12 min-w-0 rounded-xl border border-slate-300 px-2 text-base" />))}</div>
    </div>);
}

type Row = Dim & { key: string; cell_no: number | null; kind: 'cell' | 'scrap'; scrap: boolean; photos: PhotoRef[] };

/** PKT of a final chocolate (owner 02-12-2026): one cell per screen with its own photo, then review. Paste-from-Excel / photo matching stay as a shortcut. */
function PktChocolate({ job, inp, laser, done }: { job: LaserJob; inp: LaserInput; laser: Laser; done: () => void }) {
  const [ver] = useState(() => layoutVer(inp));   // the piece numbers this form was opened with (0153)
  const DK = verKey(`laser-pkt-choc:${inp.id}`, { layout_version: ver });   // form draft on this phone (owner 16-12-2026)
  const { person, boot } = useSession(); const fileRef = useRef<HTMLInputElement>(null); const xlsRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useDraftState<Row[]>(DK, 'rows', () => (inp.cells ?? []).map((c) => ({ ...blank, key: `c${c.cell_no}`, cell_no: c.cell_no, kind: 'cell', scrap: false, photos: [] })));
  const [step, setStep] = useDraftState<number | 'start' | 'review'>(DK, 'step', 'start');
  const [paste, setPaste] = useDraftState(DK, 'paste', ''); const [signing, setSigning] = useState(false); const [err, setErr] = useState<string | null>(null); const [info, setInfo] = useState<string | null>(null);
  if (!inp.cells) return <p className="rounded-2xl bg-amber-50 p-4 text-amber-900">This job was issued offline. Connect once to load the chocolate&apos;s grid cells, then receive.</p>;
  const cellOf = (no: number | null) => inp.cells!.find((c) => c.cell_no === no);
  const outW = rows.reduce((s, r) => s + (Number(r.weight) || 0), 0); const inW = Number(inp.weight ?? 0);
  const set = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const isDone = (r: Row) => !!r.weight || r.scrap;
  const title = (r: Row) => (r.kind === 'scrap' ? 'Broken bit' : `Cell ${r.cell_no}`);
  const what = (r: Row) => { const c = cellOf(r.cell_no); return r.kind === 'scrap' ? 'extra broken piece (scrap)' : c?.piece_type === 'seed' ? `seed ${c.piece_no} → new block ${inp.batch_no}/Bn` : `block ${c?.piece_no} · same number comes back`; };
  const applyPaste = () => {
    const p = parsePasted(paste); const cellRows = rows.filter((r) => r.kind === 'cell');
    setRows((rs) => rs.map((r) => { const i = cellRows.indexOf(r); return i >= 0 && p[i] ? { ...r, ...p[i] } : r; }));
    setInfo(`${Math.min(p.length, cellRows.length)} rows filled in cell order. Check them below.`); setPaste(''); setStep('review');
  };
  // Upload Excel (owner 20-12-2026): the template's rows matched by Cell number, not by order
  const applyFile = async (file: File) => {
    setErr(null); setInfo(null);
    let table: string[][];
    try { table = await readTableFile(file); } catch { return setErr(`Could not read ${file.name}. Save it as .xlsx or .csv from the template.`); }
    const { records, missing } = rowsByHeader(table, PKT_COLS);
    if (missing.length) return setErr(`${file.name}: column ${missing.join(', ')} not found. Use Download Template (.xlsx).`);
    const num = (v?: string) => (v ?? '').replace(',', '.').replace(/[^0-9.]/g, '');
    const byCell = new Map(records.filter((r) => num(r.weight)).map((r) => [Number(r.cell), r]));
    const unknown = [...byCell.keys()].filter((c) => !rows.some((r) => r.kind === 'cell' && r.cell_no === c));
    setRows((rs) => rs.map((r) => { const x = r.kind === 'cell' && r.cell_no != null ? byCell.get(r.cell_no) : undefined;
      return x ? { ...r, weight: num(x.weight), length: num(x.length), width: num(x.width), height: num(x.height) } : r; }));
    const n = byCell.size - unknown.length;
    setInfo(`${n} cell(s) filled from ${file.name}.${unknown.length ? ` Not in this chocolate: cell ${unknown.join(', ')}.` : ''} Check them below.`);
    if (n) setStep('review');
  };
  const matchPhotos = async (files: File[]) => {
    let k = 0;
    for (const f of files) {
      const num = photoNumber(f.name, 'B'); const target = rows.find((r) => r.kind === 'cell' && r.cell_no === num);
      if (!target) continue;
      const ref = await savePhoto(f, boot?.site.code ?? 'SITE', `B (${num})`); set(target.key, { photos: [...target.photos, ref] }); k++;
    }
    setInfo(`${k} of ${files.length} photos matched by name B (n).`);
  };
  const next = (i: number) => {
    setErr(null); const r = rows[i];
    if (!isDone(r)) return setErr(`${title(r)}: enter Cts, or mark it broken.`);
    if (outW - inW > 0.00005) return setErr(`Blocks so far weigh ${outW.toFixed(3)} ct, more than the chocolate (${inW} ct).`);
    setStep(i < rows.length - 1 ? i + 1 : 'review');
  };
  const save = () => {
    setErr(null);
    const missing = rows.find((r) => !isDone(r));
    if (missing) { setStep(rows.indexOf(missing)); return setErr(`${title(missing)}: enter Cts, or mark it broken.`); }
    if (outW - inW > 0.00005) return setErr(`Blocks weigh more than the chocolate (${outW.toFixed(3)} > ${inW} ct).`);
    setSigning(true);
  };
  const head = <div className="rounded-2xl bg-white p-3 text-sm shadow-sm"><b>{inp.code}</b> {inp.piece_no} · batch {inp.batch_no} · {inW} ct · {inp.cells.length} cells</div>;
  const strip = (
    <div className="flex gap-1.5 overflow-x-auto pb-1" aria-label="Cells">
      {rows.map((r, i) => (
        <button key={r.key} onClick={() => setStep(i)} aria-current={step === i}
          className={`h-10 shrink-0 rounded-full px-3 text-sm font-semibold ${step === i ? 'bg-slate-900 text-white' : r.scrap ? 'bg-red-100 text-red-800' : r.weight ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-500'}`}>
          {r.kind === 'scrap' ? '✕' : r.cell_no}{r.photos.length ? ' 📷' : ''}</button>))}
      <button onClick={() => setStep('review')} className={`h-10 shrink-0 rounded-full px-3 text-sm font-semibold ${step === 'review' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-500'}`}>Review</button>
    </div>);

  if (step === 'start') return (
    <div className="space-y-3">
      {head}
      <p className="text-sm text-slate-600">Each cell becomes a block: a seed cell gets a new block number (B…), a block cell keeps its own number. Default WHITE · T2 · size from height.</p>
      <button onClick={() => setStep(0)} className="h-16 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white">Enter cell by cell ({rows.length}) →</button>
      <details className="rounded-2xl bg-white p-3 shadow-sm"><summary className="min-h-10 cursor-pointer text-sm font-medium">Fast entry: paste from Excel / match photos</summary>
        <textarea className="mt-2 w-full rounded-xl border border-slate-300 p-2 font-mono text-sm" rows={4} placeholder={'Cts\tL\tW\tH  (one row per cell, in cell order)'} value={paste} onChange={(e) => setPaste(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          <button className="h-11 rounded-xl border border-slate-300 px-4" onClick={applyPaste}>Fill rows</button>
          <button className="h-11 rounded-xl border border-slate-300 px-4" onClick={() => fileRef.current?.click()}>Match photos B (1), B (2)…</button>
          <button className="h-11 rounded-xl border border-slate-300 px-4" onClick={() => xlsRef.current?.click()}>Upload Excel</button>
          <button className="h-11 rounded-xl border border-slate-300 px-4" onClick={() => downloadTemplate(pktTemplate(inp.piece_no ?? 'chocolate', inp.cells!.map((c) => ({ cell_no: c.cell_no, piece_no: c.piece_no ?? null }))))}>Download Template (.xlsx)</button>
          <input ref={xlsRef} type="file" hidden aria-label="Excel file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void applyFile(f); }} />
        </div>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { void matchPhotos(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
      </details>
      {info && <p className="text-sm text-emerald-700" role="status">{info}</p>}
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
    </div>);

  if (typeof step === 'number') {
    const r = rows[step]; const band = bandFor(n(r.height), laser.bands);
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between text-sm"><button onClick={() => setStep('start')} className="font-medium text-slate-600 underline">{inp.piece_no}</button>
          <span className="text-slate-500">{inW} ct</span></div>
        {strip}
        <section data-kb-context={`${title(r)} · ${step + 1} of ${rows.length}`} className={`rounded-2xl p-4 shadow-sm ${r.scrap ? 'bg-red-50' : 'bg-white'}`}>
          <p className="text-xs font-medium text-slate-600">Piece {step + 1} of {rows.length}</p>
          <div className="flex items-start justify-between gap-2">
            <div><h2 className="text-xl font-bold">{title(r)}</h2><p className="mb-3 text-sm text-slate-500">{what(r)}</p></div>
            {r.kind === 'cell'
              ? <button onClick={() => set(r.key, { scrap: !r.scrap })} aria-pressed={r.scrap} className={`h-10 shrink-0 rounded-xl px-3 text-sm font-semibold ${r.scrap ? 'bg-red-600 text-white' : 'border border-red-300 text-red-700'}`}>{r.scrap ? 'Broken ✓' : 'Broken?'}</button>
              : <button onClick={() => { setRows((rs) => rs.filter((x) => x.key !== r.key)); setStep('review'); }} className="h-10 rounded-xl border border-red-300 px-3 text-sm text-red-700">Remove</button>}
          </div>
          {r.scrap && r.kind === 'cell' && <p className="mb-2 text-sm text-red-800">Broken: goes to scrap. Enter the Cts if it was weighed, otherwise leave it empty.</p>}
          <div className="grid grid-cols-2 gap-2">
            <Num label="Cts" value={r.weight} onChange={(v) => set(r.key, { weight: v })} className="col-span-2" />
            {(['length', 'width', 'height'] as const).map((k) => <Num key={k} label={k[0].toUpperCase() + k.slice(1) + ' mm'} value={r[k]} onChange={(v) => set(r.key, { [k]: v })} className={k === 'height' ? 'col-span-2' : ''} />)}
          </div>
          {band && !r.scrap && r.kind === 'cell' && <p className="mt-1 text-xs text-slate-500">Size {band.label}</p>}
          <div className="mt-3"><PhotoInput label={`Photo of ${title(r)}`} kind={r.kind === 'cell' ? `B (${r.cell_no})` : 'scrap'} value={r.photos} onChange={(v) => set(r.key, { photos: v })} /></div>
        </section>
        <p className="text-sm text-slate-600">So far {outW.toFixed(3)} of {inW} ct · {rows.filter(isDone).length} of {rows.length} done</p>
        {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
        <div className="flex gap-2">
          {step > 0 && <button onClick={() => { setErr(null); setStep(step - 1); }} className="h-14 rounded-2xl border border-slate-300 bg-white px-5 font-semibold" aria-label="Previous piece">←</button>}
          <button onClick={() => next(step)} className="h-14 flex-1 rounded-2xl bg-slate-900 text-lg font-semibold text-white">{step < rows.length - 1 ? `Next: ${title(rows[step + 1])} →` : 'Review →'}</button>
        </div>
      </div>);
  }

  return (
    <div className="space-y-3">
      <DraftBar draft={DK} />
      {head}
      {strip}
      {info && <p className="text-sm text-emerald-700" role="status">{info}</p>}
      <ul className="divide-y divide-slate-100 rounded-2xl bg-white shadow-sm">
        {rows.map((r, i) => (
          <li key={r.key}><button onClick={() => setStep(i)} aria-label={`${title(r)} ${r.scrap ? 'broken' : ''} ${r.weight || 'empty'}`} className={`flex min-h-14 w-full items-center justify-between gap-2 px-3 py-2 text-left ${r.scrap ? 'bg-red-50' : ''}`}>
            <span><b>{title(r)}</b>{r.scrap && r.kind === 'cell' && <span className="ml-2 text-xs font-semibold text-red-700">broken</span>}
              <span className="block text-xs text-slate-500">{r.length || '—'}×{r.width || '—'}×{r.height || '—'} mm · {r.photos.length ? `📷 ${r.photos.length}` : <span className="text-amber-700">no photo</span>}</span></span>
            <span className={`text-lg font-bold tabular-nums ${isDone(r) ? '' : 'text-amber-600'}`}>{r.weight || (r.scrap ? '—' : 'enter')} {r.weight && <span className="text-sm font-normal text-slate-500">ct</span>}</span></button></li>))}
      </ul>
      <button className="h-11 w-full rounded-xl border border-dashed border-slate-400" onClick={() => { const k = `s${Date.now()}`; setRows((rs) => [...rs, { ...blank, key: k, cell_no: null, kind: 'scrap', scrap: true, photos: [] }]); setStep(rows.length); }}>+ Broken bit / extra row</button>
      <div className="rounded-2xl bg-slate-900 p-3 text-white">Blocks {outW.toFixed(3)} ct / chocolate {inW} ct · laser loss {lossText(inW, outW)}</div>
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <button onClick={save} className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white">Save blocks · sign with PIN</button>
      {signing && <TwoSignOff first={job.outside ? undefined : { title: 'Returned by (laser)', suggest: job.to, allowedRoles: ['laser'] }} second={{ title: 'Received by (lab)' }} onCancel={() => setSigning(false)} onSigned={async (ret) => {
        const out = rows.filter((r) => r.weight);
        await act('laser.receive_pkt_chocolate', { job_id: job.id, input_id: inp.id, layout_version: ver, returned_by: ret?.id ?? null, photos: rows.flatMap((r) => r.photos),
          rows: out.map((r) => ({ cell_no: r.cell_no, kind: r.kind === 'scrap' || r.scrap ? 'scrap' : 'cell', weight: Number(r.weight), length: n(r.length), width: n(r.width), height: n(r.height),
            photo_id: r.photos[0]?.id ?? null })) }, person!.id, undefined, undefined, { draft: DK });
        done();
      }} />}
    </div>
  );
}

/** kind: a new part is a new seed (default) or a sub-block with its own block number (owner 08-12-2026) */
type Piece = Dim & { photos: PhotoRef[]; kind?: 'seed' | 'block' };
const PARTS = [2, 3, 4, 5, 6];

/** PKT of a block (owner 02-12-2026): choose Remove seed or how many parts, then enter the pieces ONE AT A TIME, each with its own photo, then review. */
function PktBlock({ job, inp, laser, done }: { job: LaserJob; inp: LaserInput; laser: Laser; done: () => void }) {
  const DK = `laser-pkt-block:${inp.id}`;   // form draft on this phone (owner 16-12-2026)
  const { person } = useSession();
  const lw: Piece = { ...blank, length: String(inp.length ?? ''), width: String(inp.width ?? ''), photos: [] };
  const seedLw: Piece = inp.seed ? { ...blank, length: String(inp.seed.length ?? ''), width: String(inp.seed.width ?? ''), photos: [] } : lw;
  const [mode, setMode] = useDraftState<'seed_removal' | 'slice' | null>(DK, 'mode', null);
  const [pieces, setPieces] = useDraftState<Piece[]>(DK, 'pieces', []);
  const [step, setStep] = useDraftState<number | 'choose' | 'review'>(DK, 'step', 'choose');
  const [signing, setSigning] = useState(false); const [err, setErr] = useState<string | null>(null);
  const inW = Number(inp.weight ?? 0), outW = pieces.reduce((s, d) => s + (Number(d.weight) || 0), 0);
  const over = inp.weight != null && outW - inW > 0.00005;   // no recorded weight (weighed together at end cycle): nothing to check against
  const isBlock = (i: number) => mode === 'slice' && i > 0 && pieces[i]?.kind === 'block';
  const name = (i: number) => (i === 0 ? `Block ${inp.piece_no}` : mode === 'seed_removal' ? `Seed ${inp.seed?.seed_no ?? ''}` : isBlock(i) ? `Sub-block ${i}` : `New seed ${i}`);
  const sub = (i: number) => (i === 0 ? 'keeps its number' : mode === 'seed_removal' ? 'same seed number · back to seeds for the next run'
    : isBlock(i) ? 'new block B… (number given at sync) · cut from this block' : 'new seed S… (number given at sync) · remembers this block');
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
    if (over) return setErr(`Pieces so far weigh ${outW.toFixed(3)} ct, more than the block (${inW} ct).`);
    setStep(i < pieces.length - 1 ? i + 1 : 'review');
  };

  if (step === 'choose') return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-white p-3 text-sm shadow-sm"><b>{inp.code}</b> {inp.piece_no} · {inW} ct · {inp.length}×{inp.width}×{inp.height}
        {inp.seed && <span className="block text-xs text-slate-500">Grew on mother seed <b>{inp.seed.seed_no}</b> ({inp.seed.weight} ct)</span>}</div>
      <p className="font-semibold">What was done?</p>
      {inp.has_seed !== false && <button onClick={() => choose('seed_removal', 2)}
        className="min-h-16 w-full rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-sm">
        <span className="block font-semibold">Remove seed</span><span className="text-xs text-slate-500">Mother seed comes off · block + seed</span></button>}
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
          className={`h-10 shrink-0 rounded-full px-3 text-sm font-semibold ${step === i ? 'bg-slate-900 text-white' : d.weight ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-500'}`}>
          {d.weight ? '✓ ' : ''}{i + 1}{d.photos.length ? ' 📷' : ''}</button>))}
      <button onClick={() => (pieces.every((d) => d.weight) ? setStep('review') : undefined)}
        className={`h-10 shrink-0 rounded-full px-3 text-sm font-semibold ${step === 'review' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-500'}`}>Review</button>
    </div>);

  if (typeof step === 'number') {
    const d = pieces[step]; const band = bandFor(n(d.height), laser.bands);
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between text-sm"><button onClick={() => setStep('choose')} className="font-medium text-slate-600 underline">{mode === 'seed_removal' ? 'Remove seed' : `${pieces.length} parts`} · change</button>
          <span className="text-slate-500">{inp.piece_no} · {inW} ct</span></div>
        {strip}
        <section className={`rounded-2xl bg-white p-4 shadow-sm ${mode === 'seed_removal' && step === 1 ? 'border-2 border-emerald-200' : ''}`}>
          <p className="text-xs font-medium text-slate-600">Piece {step + 1} of {pieces.length}</p>
          <h2 className="text-xl font-bold">{name(step)}</h2>
          <p className={`mb-3 text-sm ${mode === 'seed_removal' && step === 1 ? 'text-emerald-700' : 'text-slate-500'}`}>{sub(step)}</p>
          {mode === 'slice' && step > 0 && (
            <div role="group" aria-label={`Piece ${step + 1} becomes`} className="mb-3 grid grid-cols-2 gap-2">
              {([['seed', 'New seed'], ['block', 'Sub-block']] as const).map(([k, l]) => (
                <button key={k} type="button" aria-pressed={(d.kind ?? 'seed') === k} onClick={() => patch(step, { kind: k })}
                  className={`h-12 rounded-xl border font-semibold ${(d.kind ?? 'seed') === k ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white'}`}>{l}</button>))}
            </div>)}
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
      <DraftBar draft={DK} />
      {strip}
      <ul className="divide-y divide-slate-100 rounded-2xl bg-white shadow-sm">
        {pieces.map((d, i) => (
          <li key={i}><button onClick={() => setStep(i)} className="flex min-h-16 w-full items-center justify-between gap-2 px-3 py-2 text-left">
            <span><b>{name(i)}</b><span className="block text-xs text-slate-500">{d.length || '—'}×{d.width || '—'}×{d.height || '—'} mm · {d.photos.length ? `📷 ${d.photos.length}` : <span className="text-amber-700">no photo</span>}</span></span>
            <span className="text-lg font-bold tabular-nums">{d.weight} <span className="text-sm font-normal text-slate-500">ct</span></span></button></li>))}
      </ul>
      <div className="rounded-2xl bg-slate-900 p-3 text-white">{pieces.length} pcs · out {outW.toFixed(3)}{inp.weight != null ? <> / in {inW} ct · loss {lossText(inW, outW)}</> : ' ct · no issued weight recorded'}</div>
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <button onClick={() => { if (over) return setErr(`Output (${outW.toFixed(3)}) is more than the block (${inW} ct).`); setSigning(true); }}
        className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white">Save · sign with PIN</button>
      {signing && <TwoSignOff first={job.outside ? undefined : { title: 'Returned by (laser)', suggest: job.to, allowedRoles: ['laser'] }} second={{ title: 'Received by (lab)' }} onCancel={() => setSigning(false)} onSigned={async (ret) => {
        const dimOf = (d: Piece) => ({ weight: Number(d.weight), length: n(d.length), width: n(d.width), height: n(d.height), photo_id: d.photos[0]?.id ?? null });
        await act('laser.receive_pkt_block', { job_id: job.id, input_id: inp.id, returned_by: ret?.id ?? null, mode, photos: pieces.flatMap((d) => d.photos), main: dimOf(pieces[0]),
          ...(mode === 'seed_removal' ? { other: dimOf(pieces[1]) } : { slices: pieces.slice(1).map((d) => ({ ...dimOf(d), kind: d.kind ?? 'seed' })) }) }, person!.id, undefined, undefined, { draft: DK });
        done();
      }} />}
    </div>
  );
}
