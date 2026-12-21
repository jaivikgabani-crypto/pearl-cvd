'use client';
import { useDraftState } from '@/lib/drafts';
import DraftBar from '@/components/DraftBar';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import Issued from '@/components/Issued';
import { ScanSheet } from '@/components/Scanner';
import { numMatch } from '@/lib/numMatch';
import { useTouch } from '@/lib/device';
import { TwoSignOff } from '@/components/SignOff';
import { act, type Batch, batchMatches, batchTitle, useFloor } from '@/lib/floor';
import { batchTag } from '@/lib/batchName';
import { issueRank, LASER_BOX_LABEL, type Laser } from '@/lib/laser';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { BatchName, batchName, nameMatch } from '@/components/ui';
import { fromShortCode, normalizeScan, shortCode } from '@/lib/shortcode';
import RosterPicker from '@/components/RosterPicker';
import { sizeKey } from '@/lib/peCode';
import PacketPicker from '@/components/PacketPicker';
import { packetQr } from '@/lib/labels';
import { byShift, currentShift, onLeave, onShift, type Shift, SHIFT_LABEL } from '@/lib/shift';
import { dropPacketCodes, issueLabels, type PBox, type PItem, usePacketBoard, usePacketCodes } from '@/lib/packets';

interface Pick { piece_type: 'chocolate' | 'block' | 'seed'; piece_id: string; piece_no: string; code: string | null; weight: number | null; length: number | null; width: number | null; height: number | null; batch_no?: string | null; machine?: string | null; run?: string | null; box?: string | null }
const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';
/** a waiting batch whose separated pieces are in the lab: they can go to the laser (again) and come back to the batch (owner 09-12-2026) */
const piecesInLab = (b: Batch) => b.cycles_done > 0 && !b.last_cycle?.is_final && (b.route?.at ?? 'lab') === 'lab'
  && b.last_cycle?.output === 'pieces' && b.cells.some((c) => c.piece_type === 'block' && c.piece_id);
// processes written in the Lab ↔ Laser register (owner 02-12-2026)
// only the processes on the laser tag in use (owner 05-12-2026); the plant head ticks which. No facing / PKT choice any more.
// batches whose pieces wait in the lab: only those whose cycle ended in the last 30 days are listed; older ones are found by search (owner 09-12-2026)
const RECENT_MS = 30 * 86_400_000;
const recentEnd = (b: Batch) => Date.now() - new Date(b.last_cycle?.end_at ?? 0).getTime() <= RECENT_MS;
const PROCESSES = ['Separate', 'Side DLC', 'Same Ht Facing', 'Seed Remove', 'Slice'];   // Slice (owner 06-12-2026): a block cut into slices → new seeds

// a batch's loose blocks: never the seed's loading weight (start_weight). The floor list has no per-piece weight after a
// separate-pieces cycle (weighed together), so each shows "—" and the total uses the cycle's weight
function batchPicks(b: Batch): Pick[] {
  return b.cells.filter((x) => x.piece_type === 'block' && x.piece_id).map((x) => ({ piece_type: 'block' as const, piece_id: x.piece_id!, piece_no: x.piece_no,
    code: x.barcode ? shortCode('block', x.barcode) : null, weight: null, length: null, width: x.start_width,
    height: Number(b.now_heights?.[String(x.cell_no)] ?? x.start_height ?? 0) || null, batch_no: b.batch_no ?? null }));
}

export default function Issue({ laser, issuedIds, done, preselect, batchId }: { laser: Laser; issuedIds: Set<string>; done: () => void; preselect?: string | null; batchId?: string | null }) {
  const DK = `laser-issue:${batchId ?? preselect ?? 'any'}`;   // form draft on this phone (owner 16-12-2026)
  const { person } = useSession(); const { pieces, floor } = useFloor();
  // ?pieces=<batch> (owner 06-12-2026): the loose blocks of a short cycle go out together and come back to that batch
  const forBatch = batchId ? floor?.batches?.find((b) => b.id === batchId) ?? null : null;
  const op = 'facing' as 'facing' | 'pkt'; const [procs, setProcs] = useDraftState<string[]>(DK, 'procs', []); const [q, setQ] = useState('');
  // opened from a chocolate waiting for the laser (or "Send to laser" on a batch): that chocolate is already in the list
  const [picked, setPicked] = useDraftState<Pick[]>(DK, 'picked', () => {
    const c = preselect ? laser.chocolates.find((x) => x[0] === preselect && !issuedIds.has(x[0])) : null;
    if (c) return [{ piece_type: 'chocolate', piece_id: c[0], piece_no: c[1], code: c[9], weight: c[3], length: c[4], width: c[5], height: c[6], batch_no: c[8], machine: c[11] ?? null, run: c[14] ?? null }];
    return forBatch ? batchPicks(forBatch) : [];
  });
  useEffect(() => {   // the batch arrived after the screen opened, or "Pick all" was tapped here: add its pieces (the chosen process stays)
    if (!forBatch) return;
    setPicked((p) => [...p, ...batchPicks(forBatch).filter((x) => !p.some((y) => y.piece_id === x.piece_id))]);
  }, [forBatch]); // eslint-disable-line react-hooks/exhaustive-deps
  const [issued, setIssued] = useState<{ id: string; what: string; labels?: ReturnType<typeof issueLabels>['labels'] } | null>(null);
  // packets (owner 20-12-2026): which picked blocks came from which packet, to split it (-A / -B) and print its labels after the issue
  const packets = usePacketBoard(); const pcodes = usePacketCodes((packets ?? []).map((b) => b.id));
  const [fromPkt, setFromPkt] = useState<Record<string, { box: PBox; ids: string[] }>>({});
  const pickPacket = (box: PBox, items: PItem[]) => {
    const add = items.filter((i) => !picked.some((p) => p.piece_id === i.id) && !issuedIds.has(i.id));
    setPicked((p) => [...p, ...add.map((i) => ({ piece_type: 'block' as const, piece_id: i.id, piece_no: i.no, code: i.code, weight: i.weight, length: i.length ?? null, width: i.width ?? null, height: i.height,
      batch_no: null, machine: i.machine, run: i.run }))]);
    setFromPkt((f) => ({ ...f, [box.id]: { box, ids: [...new Set([...(f[box.id]?.ids ?? []), ...add.map((i) => i.id)])] } })); setQ('');
  };
  const [outside, setOutside] = useDraftState(DK, 'outside', false); const [to, setTo] = useDraftState(DK, 'to', ''); const [challan, setChallan] = useDraftState(DK, 'challan', '');
  const [basis, setBasis] = useDraftState<'per_ct' | 'per_piece'>(DK, 'basis', 'per_ct'); const [rate, setRate] = useDraftState(DK, 'rate', ''); const [notes, setNotes] = useDraftState(DK, 'notes', ''); const [machine, setMachine] = useDraftState(DK, 'machine', '');
  const [signing, setSigning] = useState(false); const [err, setErr] = useState<string | null>(null); const [scan, setScan] = useState(false); const touch = useTouch();
  const [allOps, setAllOps] = useState(false);
  // stock blocks + finished blocks (a batch that ended: its pieces may be cut instead of going to the owner, owner 09-12-2026)
  const laserBlocks = useMemo(() => [...(pieces?.blocks ?? []), ...(pieces?.finished ?? [])], [pieces]);
  const fin = useMemo(() => new Set((pieces?.finished ?? []).map((b) => b[0])), [pieces]);
  // seeds for repair (owner 09-12-2026): facing / rework only
  const seeds = useMemo(() => pieces?.seeds ?? [], [pieces]);
  const seedPick = (s: (typeof seeds)[number]): Pick => ({ piece_type: 'seed', piece_id: s[0], piece_no: s[1], code: shortCode('seed', s[2]), weight: s[3], length: s[4], width: s[5], height: s[6], batch_no: 'seed · repair', machine: s[8] ?? null, run: s[9] ?? null });
  const results = useMemo<Pick[]>(() => {
    const t = q.trim().toLowerCase(); if (t.length < 2) return [];
    const code = fromShortCode(q); const taken = new Set([...picked.map((p) => p.piece_id), ...issuedIds]);
    // BOX-2 (Lab, issue first) before BOX-1 before the rest (owner 20-12-2026)
    const choc = [...laser.chocolates].sort((a, b) => issueRank(a[12]) - issueRank(b[12])).filter((c) => (op === 'pkt' ? c[7] : true) && !taken.has(c[0]) && ((/[a-z]/i.test(q) && nameMatch(q, batchName(c[11], c[14]))) || c[1].toLowerCase().includes(t) || c[2] === q.trim() || c[2] === code || c[1] === code || (c[9] ?? '').toLowerCase() === t || (c[8] ?? '').toLowerCase().includes(t) || numMatch(q, c[3], c[4], c[5], c[6])))
      .slice(0, 25).map((c) => ({ piece_type: 'chocolate' as const, piece_id: c[0], piece_no: c[1], code: c[9], weight: c[3], length: c[4], width: c[5], height: c[6], batch_no: c[8], machine: c[11] ?? null, run: c[14] ?? null, box: c[12] ?? null }));
    const blk = laserBlocks.filter((b) => !taken.has(b[0]) && ((/[a-z]/i.test(q) && !!(b[8] || b[9]) && nameMatch(q, batchName(b[8], b[9]))) || b[1].toLowerCase().includes(t) || b[2] === q.trim() || b[2] === code || (shortCode('block', b[2]) ?? '').toLowerCase() === t || numMatch(q, b[3], b[4], b[5], b[6])))
      .slice(0, 25).map((b) => ({ piece_type: 'block' as const, piece_id: b[0], piece_no: b[1], code: shortCode('block', b[2]), weight: b[3], length: b[4], width: b[5], height: b[6], batch_no: fin.has(b[0]) ? 'finished piece' : undefined, machine: b[8] ?? null, run: b[9] ?? null }));
    const sds = seeds.filter((x) => !taken.has(x[0]) && ((/[a-z]/i.test(q) && !!(x[8] || x[9]) && nameMatch(q, batchName(x[8], x[9]))) || x[1].toLowerCase().includes(t) || x[2] === q.trim() || x[2] === code || (shortCode('seed', x[2]) ?? '').toLowerCase() === t || numMatch(q, x[3], x[4], x[5], x[6])))
      .slice(0, 15).map(seedPick);
    return [...choc, ...blk, ...sds];
  }, [q, op, laser.chocolates, laserBlocks, seeds, fin, picked, issuedIds]);   // eslint-disable-line react-hooks/exhaustive-deps
  // machine and run name of each piece as badges (owner 10-12-2026): chocolates carry them; blocks / seeds from the cycle they last grew in
  const [info, setInfo] = useState<Record<string, { machine: string | null; run: string | null }>>({});
  const ask = [...new Set([...results, ...picked].filter((x) => x.piece_type !== 'chocolate' && !x.machine && !x.run && !(x.piece_no in info)).map((x) => x.piece_no))].sort().join(',');
  useEffect(() => {
    if (!ask || !navigator.onLine) return; const keys = ask.split(',');
    void supabase().rpc('piece_label_info', { p_keys: keys }).then(({ data }) => {
      if (!data) return; const got = data as Record<string, { machine: string | null; run: string | null }>;
      setInfo((o) => ({ ...o, ...Object.fromEntries(keys.map((k) => [k, got[k] ?? { machine: null, run: null }])) }));
    });
  }, [ask]);
  // the laser plan chosen at the Result (0142): a picked chocolate pre-ticks its planned processes and fills Remarks (still editable)
  const planned = useRef(new Set<string>());
  const chocIds = picked.filter((p) => p.piece_type === 'chocolate' && !planned.current.has(p.piece_id)).map((p) => p.piece_id).sort().join(',');
  useEffect(() => {
    if (!chocIds || !navigator.onLine) return; const ids = chocIds.split(','); ids.forEach((id) => planned.current.add(id));
    void supabase().from('cycles').select('laser_plan, laser_remark').in('output_chocolate_id', ids).is('deleted_at', null).then(({ data }) => {
      const rows = (data ?? []) as { laser_plan: string[] | null; laser_remark: string | null }[];
      const plan = [...new Set(rows.flatMap((x) => x.laser_plan ?? []))].filter((x) => PROCESSES.includes(x));
      const rem = rows.map((x) => x.laser_remark?.trim()).filter(Boolean).join(' · ');
      if (plan.length) setProcs((x) => [...new Set([...x, ...plan])]);
      if (rem) setNotes((n) => (n.trim() ? n : rem));
    });
  }, [chocIds]); // eslint-disable-line react-hooks/exhaustive-deps
  const at = (x: Pick) => (x.piece_type === 'chocolate' || x.machine || x.run ? { machine: x.machine ?? null, run: x.run ?? null } : info[x.piece_no] ?? { machine: null, run: null });
  const oldBatches = useMemo(() => { const t = q.trim().toLowerCase(); if (t.length < 2 || forBatch) return [];
    return (floor?.batches ?? []).filter((b) => piecesInLab(b) && !recentEnd(b) && batchMatches(b, t)).slice(0, 10); }, [q, floor, forBatch]);
  // exact match for a scanned / typed code: barcode, piece number or short code (C527 / B3462)
  const exact = (raw: string): Pick | null => {
    // the packet slip printed after the Result (owner 21-12-2026): QR "CH · PE10-DEC03" = that machine + run's chocolate
    const slip = raw.trim().toUpperCase().replace(/\s+/g, '');
    if (/^CH·PE\d{2}-/.test(slip)) {
      const c = laser.chocolates.find((x) => !issuedIds.has(x[0]) && packetQr(x[11], x[14]).replace(/\s+/g, '') === slip);
      if (c) return { piece_type: 'chocolate', piece_id: c[0], piece_no: c[1], code: c[9], weight: c[3], length: c[4], width: c[5], height: c[6], batch_no: c[8], machine: c[11] ?? null, run: c[14] ?? null };
    }
    const v = normalizeScan(raw), code = fromShortCode(v), up = v.toUpperCase();
    const c = laser.chocolates.find((x) => (op === 'pkt' ? x[7] : true) && (x[2] === v || x[1] === v || x[1] === code || (x[9] ?? '').toUpperCase() === up));
    if (c) return { piece_type: 'chocolate', piece_id: c[0], piece_no: c[1], code: c[9], weight: c[3], length: c[4], width: c[5], height: c[6], batch_no: c[8], machine: c[11] ?? null, run: c[14] ?? null };
    const b = laserBlocks.find((x) => x[2] === v || x[2] === code || x[1] === v);
    if (b) return { piece_type: 'block', piece_id: b[0], piece_no: b[1], code: shortCode('block', b[2]), weight: b[3], length: b[4], width: b[5], height: b[6], batch_no: fin.has(b[0]) ? 'finished piece' : undefined };
    const sd = seeds.find((x) => x[2] === v || x[2] === code || x[1] === v || (shortCode('seed', x[2]) ?? '').toUpperCase() === up);
    return sd ? seedPick(sd) : null;
  };
  const addScanned = (raw: string) => {
    const r = exact(raw);
    if (!r) return { ok: false, text: `${raw}: not available for the laser` };
    if (picked.some((p) => p.piece_id === r.piece_id)) return { ok: false, text: `${r.code ?? r.piece_no} is already in the list` };
    if (issuedIds.has(r.piece_id)) return { ok: false, text: `${r.code ?? r.piece_no} is already issued` };
    setPicked((p) => [...p, r]); return { ok: true, text: `Added ${r.code ?? ''} ${r.piece_no} · ${r.weight ?? '—'} ct` };
  };
  if (!person) return null;
  // laser operators straight from the server (0148: active laser staff, with their shift); current shift first
  const shiftNow = currentShift(); const ops = byShift(laser.operators, shiftNow);
  const opsMain = ops.filter((o) => onShift(o, shiftNow) || o.id === to);
  const opsShown = allOps || !opsMain.length ? ops : opsMain; const opsHidden = ops.length - opsMain.length;
  const sum = picked.reduce((s, p) => s + Number(p.weight ?? 0), 0);
  // all picked pieces are one batch's, weighed only together at end cycle: that weight is the total
  const together = forBatch && picked.length && picked.every((p) => p.weight == null && p.batch_no === (forBatch.batch_no ?? null)) ? forBatch.weight_now ?? forBatch.last_cycle?.output_weight ?? null : null;
  const total = Number(together ?? sum);
  const go = () => {
    setErr(null);
    if (!picked.length) return setErr('Add at least one piece.');
    if (!to) return setErr(outside ? 'Choose the outside party.' : 'Choose the laser operator.');
    if (!procs.length) return setErr('Choose the process (Separate, Side DLC, Same Ht Facing, Seed Remove, Slice).');
    setSigning(true);
  };
  if (issued) return <Issued type="laser" ids={[issued.id]} what={issued.what} done={done} labels={issued.labels} />;
  return (
    <div className="space-y-4">
      <DraftBar draft={DK} />
      <section className="rounded-2xl bg-white p-4 shadow-sm" aria-label="Find pieces">
        <div className="flex gap-2">
          <input className={input} placeholder="Scan, or type no., carat or size (1.25, 4.6, 200-250)" aria-label="Search pieces" value={q} autoFocus
            onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && q.trim()) { e.preventDefault(); const r = addScanned(q); if (r.ok) setQ(''); else setErr(r.text); } }} />
          {touch && <button type="button" onClick={() => setScan(true)} className="h-12 shrink-0 rounded-xl bg-slate-900 px-4 text-white" aria-label="Scan with camera">📷 Scan</button>}
        </div>
        <PacketPicker q={q} packets={packets} codes={pcodes} taken={new Set([...picked.map((p) => p.piece_id), ...issuedIds])} onPick={pickPacket} />
        {oldBatches.length > 0 && <ul className="mt-1 divide-y divide-slate-100 rounded-xl border border-slate-200" aria-label="Older batches found">{oldBatches.map((b) => (
          <li key={b.id}><Link href={`/laser?pieces=${b.id}`} className="flex min-h-14 items-center justify-between gap-2 px-3 py-2">
            <span><span className="mr-2 rounded bg-sky-700 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">batch</span>{batchTag(b) ? <><BatchName machine={batchTag(b)!.machine} run={batchTag(b)!.run} asTitle />{b.batch_no && <span className="text-xs text-slate-500"> {b.batch_no}</span>}</> : <b>{b.batch_no ?? 'New batch'}</b>} · {b.cells.filter((c) => c.piece_type === 'block' && c.piece_id).length} pcs
              <span className="block text-xs text-slate-500">After cycle {b.cycles_done} · separated, in the lab</span></span>
            <span className="font-semibold text-sky-700">Pick all →</span></Link></li>))}</ul>}
        {results.length > 0 && <ul className="mt-1 max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
          {results.map((r) => <li key={r.piece_id}><button className="min-h-14 w-full px-3 py-2 text-left" onClick={() => { setPicked((p) => [...p, r]); setQ(''); }}>
            <span className={`mr-2 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase text-white ${r.piece_type === 'chocolate' ? 'bg-amber-700' : r.piece_type === 'seed' ? 'bg-emerald-700' : 'bg-violet-600'}`}>{r.piece_type}</span>
            {r.box && <span className={`mr-2 rounded px-1.5 py-0.5 text-[10px] font-bold ${issueRank(r.box) === 0 ? 'bg-sky-100 text-sky-900' : 'bg-slate-100 text-slate-700'}`}>{LASER_BOX_LABEL[r.box] ?? r.box}</span>}
            {at(r).machine || at(r).run ? <><BatchName machine={at(r).machine} run={at(r).run} asTitle /> <span className="text-slate-500">{r.code}</span></> : <><b>{r.code}</b> {r.piece_no}</>}<span className="block text-xs text-slate-500">{r.weight ?? '—'} ct · {r.length ?? '—'}×{r.width ?? '—'}×{r.height ?? '—'}{r.batch_no ? ` · ${r.batch_no}` : ''}</span></button></li>)}
        </ul>}
        {q.trim().length >= 2 && !results.length && !oldBatches.length && <p className="mt-2 text-sm text-slate-500">No available piece for {op === 'pkt' ? 'PKT (final chocolates and blocks)' : 'facing (chocolates between cycles and blocks)'}.</p>}
        <ul className="mt-3 divide-y divide-slate-100">
          {picked.map((p) => <li key={p.piece_id} className="flex items-center justify-between py-2 text-sm"><span>{at(p).machine || at(p).run ? <><BatchName machine={at(p).machine} run={at(p).run} asTitle /> <span className="text-slate-500">{p.code}</span></> : <><b>{p.code}</b> {p.piece_no}</>} · {p.weight ?? '—'} ct</span>
            <button className="h-10 px-3 text-red-600" onClick={() => { setPicked((x) => x.filter((y) => y.piece_id !== p.piece_id));
              setFromPkt((f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, { ...v, ids: v.ids.filter((id) => id !== p.piece_id) }]))); }} aria-label={`Remove ${p.piece_no}`}>✕</button></li>)}
        </ul>
      </section>
      <section className="space-y-3" aria-label="Process and machine">
        <h2 className="font-semibold">Process</h2>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Process">
          {PROCESSES.map((pr) => <button key={pr} onClick={() => setProcs((x) => (x.includes(pr) ? x.filter((y) => y !== pr) : [...x, pr]))} aria-pressed={procs.includes(pr)}
            className={`h-11 rounded-xl px-4 font-semibold ${procs.includes(pr) ? 'bg-sky-700 text-white' : 'border border-slate-200 bg-white'}`}>{pr}</button>)}
        </div>
        <RosterPicker label="Laser machine" list={laser.machines ?? []} procs={procs} sizes={picked.map((p) => sizeKey(p.length, p.width))} value={machine} onChange={setMachine} />
      </section>
      {!forBatch && !picked.length && (floor?.batches ?? []).some((b) => piecesInLab(b) && recentEnd(b)) && (
        <section className="rounded-2xl bg-white p-4 shadow-sm" aria-label="Pieces of a batch">
          <h3 className="mb-2 font-semibold">Pieces of a batch</h3>
          <ul className="divide-y divide-slate-100">{(floor?.batches ?? []).filter((b) => piecesInLab(b) && recentEnd(b)).map((b) => (
            <li key={b.id}><Link href={`/laser?pieces=${b.id}`} className="flex min-h-14 items-center justify-between gap-2 py-2">
              <span>{batchTag(b) ? <><BatchName machine={batchTag(b)!.machine} run={batchTag(b)!.run} asTitle />{b.batch_no && <span className="text-xs text-slate-500"> {b.batch_no}</span>}</> : <b>{b.batch_no ?? 'Batch'}</b>} · {b.cells.filter((c) => c.piece_type === 'block' && c.piece_id).length} pcs
                <span className="block text-xs text-slate-500">After cycle {b.cycles_done} · separated, in the lab</span></span>
              <span className="font-semibold text-sky-700">Pick all →</span></Link></li>))}</ul>
        </section>)}
      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm" aria-label="Operator">
        {/* in-house laser is the usual way; an outside party is rare (owner 09-12-2026), so it is a small link */}
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold">{outside ? 'Outside laser party' : 'Laser operator'}{!outside && <span className="ml-2 text-xs font-normal text-slate-500">{SHIFT_LABEL[shiftNow]} shift first</span>}</span>
          <button type="button" onClick={() => { setOutside(!outside); setTo(''); }} className="min-h-11 px-1 text-sm text-slate-500 underline underline-offset-2">
            {outside ? 'Back to in-house' : 'Outside party (rare)'}</button>
        </div>
        {outside ? <select className={input} value={to} onChange={(e) => setTo(e.target.value)} aria-label="Issue to">
          <option value="">Choose party…</option>
          {laser.parties.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select> : <>
          {/* 1-tap operator chips (owner 21-12-2026): the laser staff on the current IST shift first; the rest / on leave behind a toggle */}
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Issue to">
            {opsShown.map((o) => <button key={o.id} type="button" role="radio" aria-checked={to === o.id} onClick={() => setTo(to === o.id ? '' : o.id)}
              className={`min-h-12 rounded-xl px-4 text-left font-semibold ring-1 ring-inset ${to === o.id ? 'bg-sky-700 text-white ring-sky-700' : onShift(o, shiftNow) ? 'bg-white text-slate-900 ring-sky-300' : 'bg-white text-slate-600 ring-slate-300'}`}>
              {to === o.id ? '✓ ' : ''}{o.name}{onLeave(o) ? <span className="ml-1 text-xs font-normal"> · on leave</span> : !onShift(o, shiftNow) ? <span className="ml-1 text-xs font-normal"> · {SHIFT_LABEL[o.shift as Shift] ?? ''}</span> : null}</button>)}
          </div>
          {opsHidden > 0 && <button type="button" onClick={() => setAllOps(!allOps)} aria-pressed={allOps} className="min-h-11 text-sm font-semibold text-slate-600 underline underline-offset-2">
            {allOps ? `Only ${SHIFT_LABEL[shiftNow].toLowerCase()} shift` : `All laser operators (+${opsHidden}, incl. on leave)`}</button>}
          {laser.operators.length === 0 && <p className="text-xs text-amber-700">No active laser operator. Admin adds one under Admin → People (role Laser).</p>}
        </>}
        {outside && laser.parties.length === 0 && <p className="text-xs text-amber-700">No outside laser party yet. Admin adds one under Admin → Parties.</p>}
        {outside && <div className="grid grid-cols-3 gap-2">
          <input className={input} placeholder="Challan no" value={challan} onChange={(e) => setChallan(e.target.value)} />
          <select className={input} value={basis} onChange={(e) => setBasis(e.target.value as typeof basis)}><option value="per_ct">Rate per ct</option><option value="per_piece">Rate per piece</option></select>
          <input className={input} inputMode="decimal" placeholder="Rate" value={rate} onChange={(e) => setRate(e.target.value)} />
        </div>}
        <input className={input} placeholder="Remarks (e.g. H.T. OK)" aria-label="Remarks" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </section>
      {forBatch && <p className="rounded-xl bg-sky-50 px-3 py-2 text-sm text-sky-900 ring-1 ring-inset ring-sky-200" role="note">Loose pieces of <b>{batchTitle(forBatch, 'the batch')}</b> after cycle {forBatch.cycles_done}: they come back to this batch, and the heights after the laser become the next start heights.</p>}
      {scan && <ScanSheet count={picked.length} onCode={addScanned} onClose={() => setScan(false)} />}
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      {/* the count and the Issue button stay in reach at the bottom while scrolling (owner 21-12-2026) */}
      <div className="solid-bar sticky bottom-3 z-20 space-y-1.5 rounded-2xl bg-white p-2 shadow-lg ring-1 ring-slate-900/10">
        <p className="px-2 text-sm font-semibold" aria-live="polite">{picked.length} pcs · {total.toFixed(3)} ct{together != null ? ' (weighed together)' : ''}{to ? ` · to ${(outside ? laser.parties : laser.operators).find((o) => o.id === to)?.name ?? ''}` : ''}</p>
        <button onClick={go} disabled={!picked.length} className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white disabled:opacity-50">Issue {picked.length} pcs · sign with PIN</button>
      </div>
      {signing && <TwoSignOff first={outside ? undefined : { title: 'Taken by (laser)', signer: to, allowedRoles: ['laser'] }} second={{ title: 'Handed over by (lab)' }} onCancel={() => setSigning(false)} onSigned={async (taker) => {
        const jobId = uuid();
        await act('laser.issue', { job_id: jobId, operation: op, person_id: outside ? null : to, party_id: outside ? to : null,
          challan_no: outside ? challan.trim() || null : null, rate_basis: outside ? basis : null, rate: outside && rate ? Number(rate) : null,
          gate_out_at: outside ? new Date().toISOString() : null, notes: notes.trim() || null, processes: procs, taken_by: taker?.id ?? null,
          machine_id: machine || null, pieces: picked.map((p) => ({ ...p, input_id: uuid() })), ...(forBatch ? { batch_id: forBatch.id } : {}) }, person.id, undefined, undefined, { draft: DK });
        // a partial packet issue: the packet moves on to its next letters (-A issued, -B stays); a retry never moves them twice (expect_seq)
        const live = Object.fromEntries(Object.entries(fromPkt).map(([k, v]) => [k, { ...v, ids: v.ids.filter((id) => picked.some((p) => p.piece_id === id)) }]));
        const { splits, labels } = issueLabels(live, pcodes);
        for (const sp of splits) { try { await act('packet.split', sp, person.id); } catch { /* the issue is saved; the packet keeps its old letter */ } }
        dropPacketCodes(splits.map((x) => x.box_id));
        setSigning(false);
        const toName = (outside ? laser.parties : laser.operators).find((o) => o.id === to)?.name ?? '';
        setIssued({ id: jobId, what: `${picked.length} pcs · ${total.toFixed(3)} ct to ${toName}`, labels });
      }} />}
    </div>
  );
}
