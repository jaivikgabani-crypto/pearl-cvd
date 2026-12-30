'use client';
// "Enter work & send" (owner 23-12-2026, 0157; table, parts and approval 27-12-2026, 0179): the laser sees what was issued and the target height, types
// one height, or before → after facing, of every piece in one table (laserRules), one ct for the blocks and one for the seeds, a group photo of each, and sends them with its own PIN: to
// Polish (an Admin or a Shift Incharge approves it first) or to the Lab Office Vault. Some pieces can go now, the rest stays. An admin can do it for the laser with a reason.
import PartPick from '@/components/PartPick';
import { PeCode } from '@/components/PeCode';
import { useRef, useState } from 'react';
import BlockCards from '@/components/laser/BlockCards';
import LotHeader from '@/components/laser/LotHeader';
import Dest from '@/components/laser/Dest';
import { PieceTable, UmBox } from '@/components/laser/HeightTable';
import { WorkBar } from '@/components/OpenJobCard';
import Num from '@/components/Num';
import PhotoInput from '@/components/PhotoInput';
import type { Sent } from '@/components/SentLot';
import HeightsPaste from '@/components/floor/HeightsPaste';
import LossNote from '@/components/LossNote';
import { usePinGate } from '@/components/SignOff';
import { HoldsBadge } from '@/components/PacketCard';
import WorkDraft from '@/components/WorkDraft';
import { Loading } from '@/components/ui';
import { act, useFloor } from '@/lib/floor';
import { aimsOf, comesBack, POST, PRE, SEED_REMOVE, SLICE, WHOLE_NO_POLISH } from '@/lib/laserRules';
import { lossOf } from '@/lib/passes';
import { hRange } from '@/lib/polishSend';
import { slotsOf, putAt } from '@/lib/laserCard';
import { type Laser, type LaserInput, type LaserJob, lossText, piecesText } from '@/lib/laser';
import { converted, emptyLot, has, heightSaved, heldOf, isWhole, type Kind, kindCt, lotCt, type LotForm, lotKey, lotOfCells, lotOfInputs, lotPayload, lotProblem, type LotRow, notFaced, nowIn, oneCol, outLines, parseUm, restForm, rowOf, seedOff, slicing, wholeJob, wholeLot, wholePayload } from '@/lib/laserLot';
import type { Dest as To } from '@/lib/laserSend';
import { layoutVer } from '@/lib/layout';
import { uuid } from '@/lib/outbox';
import type { PacketBrief } from '@/lib/packetCard';
import { dropPacketCodes } from '@/lib/packets';
import type { ServerDraft } from '@/lib/serverDraft';
import { useSession } from '@/lib/session';
import { pickedOr, staffFor, staffName } from '@/lib/staff';

const card = 'rounded-2xl bg-white p-4 shadow-sm';
const chip = (on: boolean) => `min-h-11 rounded-xl border px-3 text-sm font-semibold ${on ? 'ui-picked' : 'border-slate-200 bg-white text-slate-700'}`;
const WORD: Record<Kind, string> = { blocks: 'blocks', seeds: 'seeds' };
/** the typed work of a job on the server, one form per lot */
export type LaserDraft = Record<string, LotForm>;
interface Reply { send_id: string; gate_id?: string; approver?: string | null; to_polish?: number; to_lab?: number; left?: number; held?: number; packets?: PacketBrief[] }

/** the same height for every box that is still empty; what is typed or known stays */
function FillAll({ label, target, one, of = '', cols = [PRE, POST], onFill }: { label: string; target?: number | null; /** a single height */ one?: boolean; /** "blocks" / "seeds" when both stand together */ of?: string; /** what the two boxes are called on this screen */ cols?: string[]; onFill: (col: 'b' | 'a', v: string) => void }) {
  const [b, setB] = useState(''); const [a, setA] = useState(''); const [open, setOpen] = useState(false);
  return (
    <div data-keep-kb className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {!!target && <button type="button" onClick={() => onFill('a', String(target))} className={chip(false)}>{cols[1]} = {target} µm for all {of}</button>}
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={chip(open)}>Same height for all {of}</button></div>
      {open && <div className={`grid items-end gap-2 ${one ? 'grid-cols-[1fr_auto]' : 'grid-cols-[1fr_1fr_auto]'}`}>
        {!one && <label className="text-xs font-medium">{cols[0]} µm<UmBox label={`${label}: ${PRE.toLowerCase()} height for all (µm)`} value={b} onChange={setB} /></label>}<label className="text-xs font-medium">{one ? 'Height (µm)' : `${cols[1]} µm`}<UmBox label={`${label}: ${one ? '' : `${POST.toLowerCase()} `}height for all (µm)`} value={a} onChange={setA} /></label>
        <button type="button" disabled={!parseUm(a) && !parseUm(b)} onClick={() => { if (parseUm(b)) onFill('b', String(parseUm(b))); if (parseUm(a)) onFill('a', String(parseUm(a))); setOpen(false); }} className="h-12 rounded-xl btn-liquid px-4 font-semibold disabled:opacity-40">Fill</button></div>}
    </div>);
}

/** `reason`: an admin enters it for the laser (kept in the log) */
export default function Send({ job, laser, pieces, d, onSent, reason }: { job: LaserJob; laser: Laser; /** the lot: one chocolate, what is left of one, or the loose pieces */ pieces: LaserInput[]; d: ServerDraft<LaserDraft>; onSent: (s: Sent) => void; reason?: string }) {
  const { floor, fresh } = useFloor(); const { person, boot } = useSession(); const { gate, pinEl } = usePinGate();
  const choc = pieces.find((i) => i.piece_type === 'chocolate') ?? null;
  const batch = choc ? floor?.batches?.find((b) => b.last_cycle?.chocolate?.id === choc.piece_id) ?? null : null;
  const [ver] = useState(() => layoutVer(batch ?? choc)); const [sid, setSid] = useState(() => uuid());
  const [err, setErr] = useState<string | null>(null); const [reweigh, setReweigh] = useState(false); const [size, setSize] = useState(false); const lastBox = useRef('');
  // wait for the floor before height entry: the job's own cell list can still hold pieces that left the batch
  if (choc && !batch && !fresh) return <Loading text="Loading the pieces…" />;
  const key = lotKey(pieces, ver); const f: LotForm = { ...emptyLot, ...d.v[key] };
  const put = (v: Partial<LotForm> | ((x: LotForm) => Partial<LotForm>)) => { setErr(null); d.set((all) => { const x = { ...emptyLot, ...all[key] }; return { ...all, [key]: { ...x, ...(typeof v === 'function' ? v(x) : v) } }; }); };
  const row = (k: string, v: Partial<LotRow>) => put((x) => ({ rows: { ...x.rows, [k]: { ...x.rows[k], ...v } } }));

  // a total ct counts only for the pieces it was weighed with: another pick, another weighing
  const pickSome = (next: string[] | null) => { const set = (s: string[] | null) => list.map((p) => p.key).filter((k) => !s || s.includes(k)).join(); const changed = set(next) !== set(f.some);
    if (changed && (f.total.blocks || f.total.seeds)) setReweigh(true); put(changed ? { some: next, total: {} } : { some: next }); };
  const whole = !!choc && isWhole(job, f); const j = whole ? wholeJob(job) : job;
  const prev = batch?.now_heights ?? batch?.last_cycle?.final_heights ?? {};
  const cells = (batch?.cells.length ? batch.cells : choc?.cells ?? []).map(({ cell_no: n }) => { const c = choc?.cells?.find((x) => x.cell_no === n); return { cell_no: n, before: Number(prev[String(n)] ?? c?.height ?? 0) || null, seed: c?.seed_on !== false }; });
  const list = whole ? wholeLot(choc!) : choc ? lotOfCells(cells) : lotOfInputs(pieces, job.inputs);
  const now = nowIn(f, list); const lines = outLines(j, f, list); const held = heldOf(f, list);
  const kinds = (['blocks', 'seeds'] as const).filter((k) => lines.some((l) => l.kind === k)); const faced = !!batch?.last_cycle?.chocolate?.faced;
  const no = Object.fromEntries(kinds.map((k) => { const w = whole ? WHOLE_NO_POLISH : notFaced(j, f, list, k, faced); return [k, w && !(reason && !whole && !/^Enter/.test(w)) ? w : null]; })) as Partial<Record<Kind, string | null>>;
  const go = Object.fromEntries(kinds.map((k) => [k, f.go[k] === 'polish' && no[k] ? undefined : f.go[k]])) as Partial<Record<Kind, To>>; const unfaced = kinds.some((k) => go[k] === 'polish' && notFaced(j, f, list, k, faced));
  const polish = kinds.filter((k) => go[k] === 'polish'); const approvers = staffFor(boot, ['admin', 'supervisor']).filter((p) => p.id !== person?.personId); const approver = pickedOr(approvers, f.approver);
  const all = now.length === list.length; const issued = choc ? choc.weight : !pieces[0]?.part_of && pieces.every((i) => i.weight != null) ? pieces.filter((i) => now.some((p) => p.key === i.id)).reduce((a, i) => a + Number(i.weight), 0) : null;
  const out = lotCt(j, f, list); const count = lines.length + held.length;
  const seeds = !whole && list.some((p) => slicing(job, p, rowOf(f, p)) || seedOff(job, p, rowOf(f, p))); const split = kinds.length === 2 || (!all && list.length > 1);
  // ct off beside height off (0173): only when every piece came back as itself
  const plain = !seeds && lines.every((l) => l.a); const hb = plain && lines.every((l) => l.b);
  const loss = out && issued && all && out <= issued && (plain || seeds) ? lossOf({ dept: 'laser', work: job.processes, wi: issued, wo: out, pcs: now.length, ...(hb && plain ? { hb: hRange(lines.map((l) => l.b! / 1000))?.avg, ha: hRange(lines.map((l) => l.a! / 1000))?.avg } : {}) }) : null;

  // Seed Remove and Slice are typed one card per block; a fill writes only empty boxes
  const cards = !whole && (has(job, SLICE) || has(job, SEED_REMOVE));
  const fill = (what: 'pieces' | 'seeds') => (col: 'b' | 'a', v: string) => put((x) => ({ rows: { ...x.rows, ...Object.fromEntries(nowIn(x, list).flatMap((p) => {
    let r = rowOf(x, p), touched = false;
    for (const s of slotsOf(j, p, r)) if (!s.shown.trim() && (what === 'pieces' ? s.at === col : s.at !== col && s.at.endsWith(col))) { r = putAt(j, r, s.at, v); touched = true; }
    return touched ? [[p.key, r]] : []; })) } }));

  const send = () => {
    const bad = lotProblem(j, f, list, issued) ?? kinds.map((k) => (f.photos[k]?.length ? null : kinds.length > 1 ? `Take the group photo of the ${WORD[k]}.` : 'Take the group photo: every piece clearly in it.')).find(Boolean)
      ?? kinds.map((k) => (go[k] ? null : kinds.length > 1 ? `Choose where the ${WORD[k]} go: Polish or Lab Office Vault.` : 'Choose where it goes: Polish or Lab Office Vault.')).find(Boolean) ?? (polish.length && !approver ? 'Choose who approves it for polish.' : null);
    setErr(bad ?? null); if (bad) return;
    const who = staffName(boot, approver) ?? 'the approver'; const where = !polish.length ? 'Lab Office Vault' : polish.length === kinds.length ? 'Polish' : `Polish (${polish[0]}) and Lab Office Vault`;
    gate(`Send ${count} pcs · ${out!.toFixed(2)} ct to ${where}`, async () => {
      let r: Reply | null = null;
      const work = whole ? wholePayload(job, f, choc!) : { ...lotPayload(j, f, list, choc ? { id: choc.id, ver } : null), ...(all ? {} : { part: true }) };
      await act('laser.send', { send_id: sid, job_id: job.id, job_no: job.job_no, dest: polish.length ? 'polish' : 'lab', to_name: where, ...(polish.length ? { approver, to_polish: polish } : {}), photos: kinds.flatMap((k) => f.photos[k] ?? []), count, total: out,
        batch_id: batch?.id ?? null, ...(reason ? { override_reason: reason } : {}), work: [work] }, person!.id, undefined, null, { onResult: (x) => { r = x as Reply; } });
      const res = r as Reply | null; dropPacketCodes((res?.packets ?? []).map((p) => p.id));
      // what is still open keeps its typed heights; the other lots of the job keep theirs
      const rest = Object.fromEntries(Object.entries(d.v).filter(([k]) => k !== key)); if (!all) rest[choc ? choc.id : key] = restForm(f, now.map((p) => p.key));
      const left = all ? 0 : list.length - now.length; d.sent(Object.keys(rest).length ? rest : null); setSid(uuid());
      onSent({ title: `Sent to ${where}`, facts: `${count} pcs · ${out!.toFixed(2)} ct`, packets: res?.packets ?? [], left, jobNo: job.job_no,
        waits: [...(polish.length ? [`Waits for the approval of ${res?.approver ?? who}. Polish gets it after that.`] : []), ...(polish.length < kinds.length || held.length ? [`${polish.length ? `The ${polish.length < kinds.length ? 'rest' : 'held pieces'}: ` : ''}waits for the PIN of the Lab Office.`] : [])] });
    });
  };
  const total = (k: Kind) => { const l = lines.filter((x) => x.kind === k); const own = l.length > 0 && l.every((x) => x.w); return (
    <Num label={`Total ct of ${l.length === 1 ? `the ${WORD[k].slice(0, -1)}` : `all ${l.length} ${WORD[k]} together`}${held.length && k === 'blocks' ? ', without the held' : ''}`} ariaLabel={`Total ct of the ${WORD[k]}`} unit="ct" value={own ? kindCt(lines, k, f)!.toFixed(3) : f.total[k] ?? ''} onChange={(v) => { setReweigh(false); put((x) => ({ total: { ...x.total, [k]: v } })); }} />); };
  const photo = (k: Kind) => <PhotoInput label={kinds.length > 1 ? `Group photo of the ${WORD[k]}` : 'Group photo: every piece clearly in it'} kind="laser" value={f.photos[k] ?? []} onChange={(v) => put((x) => ({ photos: { ...x.photos, [k]: v } }))} required />;
  const head = (k: Kind, letter: string, title: string) => <div className="flex items-center justify-between gap-2"><h2 className="font-semibold">{title}</h2><span className="flex items-center gap-2 text-xs text-slate-600">{split && 'own packet'}{split && kinds.length === 2 && ` -${letter}`}<HoldsBadge holds={k} /></span></div>;
  const seedInputs = list.length > 0 && list.every((p) => p.type === 'seed'); const main: Kind = seedInputs ? 'seeds' : 'blocks';
  const paste = <HeightsPaste um cellNos={now.filter((p) => !rowOf(f, p).hold && !converted(j, p, rowOf(f, p))).map((p) => p.sr)} onFill={(v) => put((x) => ({ rows: { ...x.rows, ...Object.fromEntries(list.filter((p) => v[String(p.sr)]).map((p) => [p.key, { ...x.rows[p.key], a: String(parseUm(v[String(p.sr)])) }])) } }))} />;
  return (
    <div className="space-y-4">
      {cards && now.length > 0 ? <LotHeader job={job} pieces={pieces} f={f} list={now} ct={all ? (issued ?? pieces.reduce((a, i) => a + Number(i.weight ?? 0), 0)) || null : issued} last={lastBox} /> : <WorkBar job={job} />}
      <WorkDraft d={d} />
      {choc && (!cards || comesBack(job.processes) === 'ask') && <div className={`${card} space-y-2`}>
        {!cards && <p className="text-sm"><PeCode no={choc.piece_no} hint={choc} /> · issued {choc.weight ?? '—'} ct · {piecesText([choc])}</p>}
        {comesBack(job.processes) === 'ask' && <div className="grid grid-cols-2 gap-2" role="group" aria-label="What came back">{([false, true] as const).map((w) => (
          <button key={String(w)} type="button" aria-pressed={whole === w} onClick={() => put({ whole: w, some: null })} className={chip(whole === w)}>{w ? 'Whole chocolate' : 'Separated'}</button>))}</div>}</div>}
      {!list.length ? <p className="rounded-2xl bg-amber-50 p-4 text-amber-900">The pieces of this chocolate are not loaded. Go back and open the job again.</p> : <>
        {list.length > 1 && <section className={`${card} space-y-2`} aria-label="Which pieces go now">
          <div className="grid grid-cols-2 gap-2"><button type="button" aria-pressed={!f.some} onClick={() => pickSome(null)} className={chip(!f.some)}>All {list.length} now</button>
            <button type="button" aria-pressed={!!f.some} onClick={() => { if (!f.some) pickSome([]); }} className={chip(!!f.some)}>{f.some ? `${now.length} of ${list.length} now` : 'Only some now'}</button></div>
          {f.some && <PartPick items={list.map((p) => ({ key: p.key, no: p.sr }))} picked={f.some} set={pickSome} stays={job.job_no ?? 'this job'} saved={new Set(list.filter((p) => heightSaved(f.rows[p.key])).map((p) => p.key))} />}
          {reweigh && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">The pieces changed: weigh them again and enter the total ct.</p>}
        </section>}
        {!now.length && <p className={`${card} text-center text-sm text-slate-600`}>Pick the pieces going now to enter heights.</p>}
        {now.length > 0 && <>
          {cards ? <>
            {has(job, SLICE) && <p className="px-1 text-sm text-slate-600">Slice: Before = as cut · After = what is left</p>}
            <details className={`${card} !py-1`}>
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-slate-600">Fill many at once</summary>
              <div className="space-y-2 pb-3">
                {now.length > 1 && <FillAll cols={['Before', 'After']} of="blocks" label="The blocks" target={has(job, SLICE) ? null : aimsOf(job).face} onFill={fill('pieces')} />}
                {seeds && <FillAll cols={['Before', 'After']} of="seeds" label="The seeds" target={has(job, SLICE) ? aimsOf(job).face : aimsOf(job).seed} onFill={fill('seeds')} />}
                {now.length > 1 && now.some((p) => !converted(j, p, rowOf(f, p))) && paste}
              </div>
            </details>
            <BlockCards job={j} f={f} list={now} set={row} onBox={(id) => { lastBox.current = id; }} />
            {(['blocks', 'seeds'] as const).filter((k) => kinds.includes(k)).map((k) => <section key={k} className={`${card} space-y-3`} aria-label={`Weigh the ${WORD[k]}`}>{head(k, k === 'blocks' ? 'A' : 'B', `Weigh the ${WORD[k]}`)}{total(k)}{photo(k)}</section>)}
          </> : <section className={`${card} space-y-3`} aria-label={`Heights of the ${WORD[main]}`}>
            {head(main, 'A', `Heights of the ${WORD[main]}`)}
            {!whole && now.length > 1 && <FillAll label={`The ${WORD[main]}`} one={oneCol(j)} target={aimsOf(job).face} onFill={fill('pieces')} />}
            {!whole && now.length > 1 && paste}
            <PieceTable job={j} f={f} list={now} set={row} />
            {whole && <><button type="button" onClick={() => setSize(!size)} aria-expanded={size} className="min-h-11 text-sm font-medium text-slate-900 underline">{size ? 'Hide L / W' : 'L / W changed?'}</button>
              {size && <div className="grid grid-cols-2 gap-2"><Num label="L (mm)" value={f.rows.whole?.len ?? String(choc!.length ?? '')} onChange={(v) => row('whole', { len: v })} /><Num label="W (mm)" value={f.rows.whole?.wid ?? String(choc!.width ?? '')} onChange={(v) => row('whole', { wid: v })} /></div>}</>}
            {kinds.includes(main) && <>{total(main)}{photo(main)}</>}
          </section>}
          {out != null && out > 0 && <p aria-live="polite" className={`px-1 text-sm tabular-nums ${issued != null && out > Number(issued) ? 'font-semibold text-red-700' : 'text-slate-600'}`}>{out.toFixed(3)} ct{issued != null && all ? ` of ${Number(issued).toFixed(3)} ct · loss ${lossText(Number(issued), out)}` : ''}</p>}
          {kinds.length > 0 && <Dest kinds={kinds} go={go} setGo={(k, v) => put((x) => ({ go: { ...x.go, [k]: v } }))} no={no} admin={job.outside ? null : laser.vault_admins?.[0]?.name ?? null} approvers={approvers} approver={approver} setApprover={(id) => put({ approver: id })} />}
          {unfaced && <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">Not faced: goes to polish on your reason, which is kept in the log.</p>}
          {loss && <section className={`${card} space-y-2`} aria-label="Loss"><LossNote l={loss} /></section>}
        </>}
      </>}
      {err && <p className="text-sm font-medium text-red-700" role="alert">{err}</p>}
      {(!list.length || now.length > 0) && <button type="button" onClick={send} disabled={d.state === 'conflict' || d.state === 'loading'} className="min-h-14 w-full rounded-2xl btn-liquid px-3 py-2 text-lg font-semibold disabled:opacity-50">{polish.length ? 'Send for approval' : go.blocks || go.seeds ? 'Send to Lab Office Vault' : 'Send'}{count && out ? ` · ${count} pcs · ${out.toFixed(2)} ct` : ''} · PIN</button>}
      {pinEl}
    </div>);
}
