'use client';
import { KindPill, kindOf } from '@/components/KindPill';
import { peShown, peText } from '@/lib/peNames';
import { PeCode } from '@/components/PeCode';
import { useDraftState } from '@/lib/drafts';
import { useNumKeys } from '@/lib/numkeys';
import DraftBar from '@/components/DraftBar';
import EnteringCt from '@/components/EnteringCt';
import { ctFor, ctValue, knownCt, lotKey } from '@/lib/enteringCt';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import Issued from '@/components/Issued';
import ScanField from '@/components/ScanField';
import WhyAgain from '@/components/WhyAgain';
import { SeedStartLine, useSeedStarts } from '@/components/SeedStart';
import { AimFields, aimOf, aimSaved, badAim } from '@/components/SrTarget';
import { aimText, seedStartText } from '@/lib/seedHeight';
import { aimsFor, faceDefault, facesPieces, issueProblem, LASER_PROCESSES, needed, presetFits, presetOf, PRESETS, tooLow, withNeeded } from '@/lib/laserRules';
import { repeats } from '@/lib/passes';
import { numMatch } from '@/lib/numMatch';
import { TwoSignOff } from '@/components/SignOff';
import { act, type Batch, batchMatches, batchTitle, useFloor, batchHint, lastCycleNo, type Pieces, refreshFloor } from '@/lib/floor';
import { batchText } from '@/lib/batchName';
import { type ChocRow, issueRank, type Laser } from '@/lib/laser';
import { uuid } from '@/lib/outbox';
import { trialRejectNote, trialRejects, withoutTrialRejects } from '@/lib/trialReject';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { nameMatch } from '@/components/ui';
import { fromShortCode, shortCode } from '@/lib/shortcode';
import { useRouter } from 'next/navigation';
import RouteLine from '@/components/RouteLine';
import { replyOf, type ScanReply } from '@/components/ScanChoice';
import { avgOf, ctStats, ctText, factsText, weigh } from '@/lib/facts';
import { batchFacts, useChocPcs } from '@/lib/lotFacts';
import { boxPlace, boxPlaces, LAB, place, type Route, routeText } from '@/lib/route';
import { askScan, scanBatch, scanPackets } from '@/lib/scanAsk';
import PacketPicker from '@/components/PacketPicker';
import { byShift, currentShift, onLeave, onShift, type Shift, SHIFT_LABEL } from '@/lib/shift';
import HeldLeftOut from '@/components/HeldLeftOut';
import { dropPacketCodes, issueLabels, type PBox, packetFree, type PItem, packetText, packetTitle, splitWarning, weighedLabels, useBoxOf, useLotOf, usePacketBoard, usePacketCodes } from '@/lib/packets';

interface Pick { piece_type: 'chocolate' | 'block' | 'seed'; piece_id: string; piece_no: string; code: string | null; weight: number | null; length: number | null; width: number | null; height: number | null; batch_no?: string | null; machine?: string | null; run?: string | null; box?: string | null }
type PieceRow = Pieces['blocks'][number];
const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';
/** a waiting batch whose separated pieces are in the lab: they can go to the laser (again) and come back to the batch (owner 09-12-2026) */
const piecesInLab = (b: Batch) => b.cycles_done > 0 && !b.last_cycle?.is_final && (b.route?.at ?? 'lab') === 'lab'
  && b.last_cycle?.output === 'pieces' && (b.cells ?? []).some((c) => c.piece_type === 'block' && c.piece_id);
// processes written in the Lab ↔ Laser register (owner 02-12-2026)
// only the processes on the laser tag in use (owner 05-12-2026); the plant head ticks which. No facing / PKT choice any more.
// batches whose pieces wait in the lab: only those whose cycle ended in the last 30 days are listed; older ones are found by search (owner 09-12-2026)
const RECENT_MS = 30 * 86_400_000;
const recentEnd = (b: Batch) => Date.now() - new Date(b.last_cycle?.end_at ?? 0).getTime() <= RECENT_MS;

// a batch's loose blocks: never the seed's loading weight (start_weight). The floor list has no per-piece weight after a
// separate-pieces cycle (weighed together), so each shows "—" and the total uses the cycle's weight
function batchPicks(b: Batch): Pick[] {
  return (b.cells ?? []).filter((x) => x.piece_type === 'block' && x.piece_id).map((x) => ({ piece_type: 'block' as const, piece_id: x.piece_id!, piece_no: x.piece_no,
    code: x.barcode ? shortCode('block', x.barcode) : null, weight: null, length: null, width: x.start_width,
    height: Number(b.now_heights?.[String(x.cell_no)] ?? x.start_height ?? 0) || null, batch_no: b.batch_no ?? null }));
}

export default function Issue({ laser, issuedIds, done, preselect, batchId, scan }: { /** a label scanned on the Laser page */ scan?: string; laser: Laser; issuedIds: Set<string>; done: () => void; preselect?: string | null; batchId?: string | null }) {
  const nk = useNumKeys(); const router = useRouter();
  const DK = `laser-issue:${batchId ?? preselect ?? 'any'}`;   // form draft on this phone (owner 16-12-2026)
  const { person } = useSession(); const { pieces: all_, floor } = useFloor(); const { pieces, n: trialOut } = useMemo(() => withoutTrialRejects(all_), [all_]);   // 0209: not offered
  // ?pieces=<batch> (owner 06-12-2026): the loose blocks of a short cycle go out together and come back to that batch
  const forBatch = batchId ? floor?.batches?.find((b) => b.id === batchId) ?? null : null;
  const op = 'facing' as 'facing' | 'pkt'; const [ticked, setProcs] = useDraftState<string[]>(DK, 'procs', []); const [why, setWhy] = useDraftState(DK, 'why', ''); const [q, setQ] = useState('');
  // opened from a chocolate waiting for the laser (or "Send to laser" on a batch): that chocolate is already in the list
  const [picked, setPicked] = useDraftState<Pick[]>(DK, 'picked', () => {
    const c = preselect ? laser.chocolates.find((x) => x[0] === preselect && !issuedIds.has(x[0])) : null;
    if (c) return [{ piece_type: 'chocolate', piece_id: c[0], piece_no: c[1], code: c[9], weight: c[3], length: c[4], width: c[5], height: c[6], batch_no: c[8], machine: c[11] ?? null, run: c[14] ?? null, box: c[12] ?? null }];
    return forBatch ? batchPicks(forBatch) : [];
  });
  const [dropped, setDropped] = useDraftState<string[]>(DK, 'dropped', []);   // taken off the list by hand: never put back by a refresh
  const [sr, setSr] = useDraftState(DK, 'sr', ''); const [per, setPer] = useDraftState(DK, 'per', '');   // target height of the seed and slices per block, as typed
  const [typedCt, setTypedCt] = useDraftState<{ key: string; v: string }>(DK, 'ct', { key: '', v: '' });   // entering weight as typed, for these pieces
  const [face, setFace] = useDraftState<string | null>(DK, 'face', null);   // height after facing; null = not touched: the average of the picked pieces
  useEffect(() => { if (batchId) void refreshFloor(true); }, [batchId]);   // a piece put on hold or taken out a moment ago must not be on this list
  useEffect(() => {   // the batch arrived or changed: its pieces come in, those that left it (held, swapped) go out (the chosen process stays)
    if (!forBatch) return; const now = batchPicks(forBatch);
    setPicked((p) => { const next = [...p.filter((x) => x.batch_no !== (forBatch.batch_no ?? null) || now.some((y) => y.piece_id === x.piece_id)), ...now.filter((x) => !dropped.includes(x.piece_id) && !p.some((y) => y.piece_id === x.piece_id))];
      return next.length === p.length && next.every((x, k) => x === p[k]) ? p : next; });
  }, [forBatch, dropped]); // eslint-disable-line react-hooks/exhaustive-deps
  const [issued, setIssued] = useState<{ id: string; what: string; route: Route; labels?: ReturnType<typeof issueLabels>['labels']; warn?: string | null } | null>(null);
  // packets (owner 20-12-2026): which picked blocks came from which packet, to split it (-A / -B) and print its labels after the issue
  const board = usePacketBoard(); const trial = useMemo(() => trialRejects(all_), [all_]); const packets = useMemo(() => board?.map((b) => ({ ...b, items: b.items.filter((i) => !trial.has(i.id)) })) ?? null, [board, trial]); const pcodes = usePacketCodes((packets ?? []).map((b) => b.id));
  const [fromPkt, setFromPkt] = useState<Record<string, { box: PBox; ids: string[] }>>({});
  const pickPacket = (box: PBox, items: PItem[]) => {
    const add = items.filter((i) => !picked.some((p) => p.piece_id === i.id) && !issuedIds.has(i.id)); setDropped((d) => d.filter((x) => !add.some((i) => i.id === x)));
    setPicked((p) => [...p, ...add.map((i) => ({ piece_type: 'block' as const, piece_id: i.id, piece_no: i.no, code: i.code, weight: i.weight, length: i.length ?? null, width: i.width ?? null, height: i.height,
      batch_no: null, machine: i.machine, run: i.run }))]);
    setFromPkt((f) => ({ ...f, [box.id]: { box, ids: [...new Set([...(f[box.id]?.ids ?? []), ...add.map((i) => i.id)])] } })); setQ('');
  };
  const [outside, setOutside] = useDraftState(DK, 'outside', false); const [to, setTo] = useDraftState(DK, 'to', ''); const [challan, setChallan] = useDraftState(DK, 'challan', '');
  const [basis, setBasis] = useDraftState<'per_ct' | 'per_piece'>(DK, 'basis', 'per_ct'); const [rate, setRate] = useDraftState(DK, 'rate', ''); const [notes, setNotes] = useDraftState(DK, 'notes', '');  // no machine here: the laser says where it runs (22-12-2026, 0150)
  const [signing, setSigning] = useState(false); const [err, setErr] = useState<string | null>(null);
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
    // Laser Box (issue first) before Hold for Laser before the rest (owner 20-12-2026)
    const choc = [...laser.chocolates].sort((a, b) => issueRank(a[12]) - issueRank(b[12])).filter((c) => (op === 'pkt' ? c[7] : true) && !taken.has(c[0]) && ((/[a-z]/i.test(q) && nameMatch(q, batchText(c[11], c[14]))) || c[1].toLowerCase().includes(t) || c[2] === q.trim() || c[2] === code || c[1] === code || (c[9] ?? '').toLowerCase() === t || (c[8] ?? '').toLowerCase().includes(t) || numMatch(q, c[3], c[4], c[5], c[6])))
      .slice(0, 25).map((c) => ({ piece_type: 'chocolate' as const, piece_id: c[0], piece_no: c[1], code: c[9], weight: c[3], length: c[4], width: c[5], height: c[6], batch_no: c[8], machine: c[11] ?? null, run: c[14] ?? null, box: c[12] ?? null }));
    const blk = laserBlocks.filter((b) => !taken.has(b[0]) && ((/[a-z]/i.test(q) && !!(b[8] || b[9]) && nameMatch(q, batchText(b[8], b[9]))) || b[1].toLowerCase().includes(t) || b[2] === q.trim() || b[2] === code || (shortCode('block', b[2]) ?? '').toLowerCase() === t || numMatch(q, b[3], b[4], b[5], b[6])))
      .slice(0, 25).map((b) => ({ piece_type: 'block' as const, piece_id: b[0], piece_no: b[1], code: shortCode('block', b[2]), weight: b[3], length: b[4], width: b[5], height: b[6], batch_no: fin.has(b[0]) ? 'finished piece' : undefined, machine: b[8] ?? null, run: b[9] ?? null }));
    const sds = seeds.filter((x) => !taken.has(x[0]) && ((/[a-z]/i.test(q) && !!(x[8] || x[9]) && nameMatch(q, batchText(x[8], x[9]))) || x[1].toLowerCase().includes(t) || x[2] === q.trim() || x[2] === code || (shortCode('seed', x[2]) ?? '').toLowerCase() === t || numMatch(q, x[3], x[4], x[5], x[6])))
      .slice(0, 15).map(seedPick);
    return [...choc, ...blk, ...sds];
  }, [q, op, laser.chocolates, laserBlocks, seeds, fin, picked, issuedIds]);   // eslint-disable-line react-hooks/exhaustive-deps
  // machine and run name of each piece as badges (owner 10-12-2026): chocolates carry them; blocks / seeds from the cycle they last grew in
  const [info, setInfo] = useState<Record<string, { machine: string | null; run: string | null }>>({});
  const askNos = [...new Set([...results, ...picked].filter((x) => x.piece_type !== 'chocolate' && !x.machine && !x.run && !(x.piece_no in info)).map((x) => x.piece_no))].sort().join(',');
  useEffect(() => {
    if (!askNos || !navigator.onLine) return; const keys = askNos.split(',');
    void supabase().rpc('piece_label_info', { p_keys: keys }).then(({ data }) => {
      if (!data) return; const got = data as Record<string, { machine: string | null; run: string | null }>;
      setInfo((o) => ({ ...o, ...Object.fromEntries(keys.map((k) => [k, got[k] ?? { machine: null, run: null }])) }));
    });
  }, [askNos]);
  const chocPcs = useChocPcs([...results, ...picked].filter((x) => x.piece_type === 'chocolate').map((x) => x.piece_id));
  // the laser plan chosen at the Result (0142): a picked chocolate pre-ticks its planned processes and fills Remarks (still editable)
  const planned = useRef(new Set<string>());
  // pieces that still belong to a batch in the Lab (loose, or in a packet after the laser separated them) go on a job of that batch and come back to it
  const home = useMemo(() => new Set((floor?.batches ?? []).filter(piecesInLab).flatMap((b) => (b.cells ?? []).map((c) => c.piece_id)).filter((x): x is string => !!x)), [floor]);
  const homes = picked.map((p) => (floor?.batches ?? []).find((b) => piecesInLab(b) && (b.cells ?? []).some((c) => c.piece_id === p.piece_id)) ?? null); const mixed = new Set(homes.map((b) => b?.id ?? '')).size > 1;
  const jobBatch = forBatch ?? (!mixed ? homes[0] ?? null : null); const planCycle = jobBatch?.last_cycle?.cycle_id ?? null;
  const chocIds = [...picked.filter((p) => p.piece_type === 'chocolate').map((p) => p.piece_id), ...(planCycle ? [`cycle:${planCycle}`] : [])].filter((x) => !planned.current.has(x)).sort().join(',');
  useEffect(() => {
    if (!chocIds || !navigator.onLine) return; const ids = chocIds.split(','); ids.forEach((id) => planned.current.add(id));
    const chocs = ids.filter((x) => !x.startsWith('cycle:')), cyc = ids.filter((x) => x.startsWith('cycle:')).map((x) => x.slice(6));
    void supabase().from('cycles').select('laser_plan, laser_remark, sr_target_um').or([chocs.length && `output_chocolate_id.in.(${chocs.join(',')})`, cyc.length && `id.in.(${cyc.join(',')})`].filter(Boolean).join(',')).is('deleted_at', null).then(({ data }) => {
      const rows = (data ?? []) as { laser_plan: string[] | null; laser_remark: string | null; sr_target_um: number | null }[];
      const plan = [...new Set(rows.flatMap((x) => x.laser_plan ?? []))].filter((x) => LASER_PROCESSES.includes(x));
      const rem = rows.map((x) => x.laser_remark?.trim()).filter(Boolean).join(' · ');
      if (plan.length) setProcs((x) => [...new Set([...x, ...plan])]);
      if (rem) setNotes((n) => (n.trim() ? n : rem));
      const um = rows.find((x) => x.sr_target_um)?.sr_target_um; if (um) setSr((x) => (x.trim() ? x : String(um)));
    });
  }, [chocIds]); // eslint-disable-line react-hooks/exhaustive-deps
  const at = (x: Pick) => (x.piece_type === 'chocolate' || x.machine || x.run ? { machine: x.machine ?? null, run: x.run ?? null } : info[x.piece_no] ?? { machine: null, run: null });
  const oldBatches = useMemo(() => { const t = q.trim().toLowerCase(); if (t.length < 2 || forBatch) return [];
    return (floor?.batches ?? []).filter((b) => piecesInLab(b) && !recentEnd(b) && batchMatches(b, t)).slice(0, 10); }, [q, floor, forBatch]);
  // what was scanned or typed + Enter (owner 23-12-2026): one set of label rules for every screen (lib/scanResolve). A label that fits several pieces asks which
  const chocPick = (c: ChocRow): Pick => ({ piece_type: 'chocolate', piece_id: c[0], piece_no: c[1], code: c[9], weight: c[3], length: c[4], width: c[5], height: c[6], batch_no: c[8], machine: c[11] ?? null, run: c[14] ?? null, box: c[12] ?? null });
  const blockPick = (b: PieceRow): Pick => ({ piece_type: 'block', piece_id: b[0], piece_no: b[1], code: shortCode('block', b[2]), weight: b[3], length: b[4], width: b[5], height: b[6], batch_no: fin.has(b[0]) ? 'finished piece' : undefined, machine: b[8] ?? null, run: b[9] ?? null });
  const boxOf = useBoxOf();
  const from = (p: Pick) => boxPlace(p.box ?? boxOf(p.piece_id));
  const lotOf = useLotOf();
  const facts = (p: Pick, where = true) => factsText({ one: p.piece_type !== 'chocolate', pcs: p.piece_type === 'chocolate' ? chocPcs(p.piece_id) : null, h: p.height, ...ctStats([{ weight: p.weight, lot: lotOf(p.piece_id) }]), where: where ? from(p) : null });
  // the seed's own height, where the target is chosen: one line when all are the same, else one for each lot
  const grown = picked.filter((p) => p.piece_type !== 'seed'); const starts = useSeedStarts(grown.map((p) => p.piece_id)); const sameStart = new Set(grown.map((p) => { const s = starts[p.piece_id]; return s === undefined ? '' : seedStartText(s); })).size === 1;
  const toName = (outside ? laser.parties : laser.operators).find((o) => o.id === to)?.name;
  // the same process done before since the last cycle (0173): one more pass, with its reason
  const lotBatch = jobBatch ?? (picked.length === 1 && picked[0].piece_type === 'chocolate' ? (floor?.batches ?? []).find((b) => b.last_cycle?.chocolate?.id === picked[0].piece_id) : null);
  // the rules (laserRules): what was ticked and what goes with it; facing aims at the average of the pieces unless a height is typed
  const types = [...new Set(picked.map((p) => p.piece_type))]; const done0 = (lotBatch?.route?.steps ?? []).filter((x) => x.dept === 'laser' && x.back_at).flatMap((x) => x.what.split(' · ')[0].split(', ')); const must = needed(ticked, types, done0); const procs = withNeeded(ticked, types, done0);
  const heights = picked.flatMap((p) => { if (p.piece_type !== 'chocolate') return [p.height]; const b = (floor?.batches ?? []).find((x) => x.last_cycle?.chocolate?.id === p.piece_id); const h = b?.now_heights ?? b?.last_cycle?.final_heights;
    const each = h ? (b!.cells ?? []).map((c) => Number(h[String(c.cell_no)])).filter((x) => x > 0) : []; return each.length ? each : [p.height]; });
  const avg = facesPieces(procs) ? faceDefault(heights) : null; const aim = { face: face ?? (avg ? String(avg.um) : ''), seed: sr, n: per }; const aims = aimOf(procs, aim); const low = avg ? tooLow(heights, aims.face) : 0;
  const again = repeats(lotBatch?.route?.steps, 'laser', procs);
  const route = (boxes: string): Route => ({ from: boxes, to: place(outside ? 'Outside laser' : 'Laser', toName ?? 'choose who'), purpose: [procs.join(' + ') || 'choose the process', aimText(procs, aims.face ?? aims.seed, aims.slices, aims.seed)].filter(Boolean).join(' · ') });
  const addPick = (r: Pick): ScanReply => {
    const name = peText(peShown(r.piece_no, r));
    if (issuedIds.has(r.piece_id)) return { ok: false, text: `${name} is already issued` };
    if (picked.some((p) => p.piece_id === r.piece_id)) return { ok: false, text: `${name} is already in the list` };
    setPicked((p) => (p.some((x) => x.piece_id === r.piece_id) ? p : [...p, r])); return { ok: true, text: `Added ${name} · ${facts(r, false)} · ${routeText(route(from(r)))}` };
  };
  const addScanned = async (raw: string): Promise<ScanReply> => {
    const all = [...laser.chocolates.map(chocPick), ...laserBlocks.map(blockPick), ...seeds.map(seedPick)]; const batches = (floor?.batches ?? []).filter((b) => piecesInLab(b) && b.last_cycle?.output === 'pieces');   // one chocolate still: its own label is the chocolate
    const bar = new Map([...laser.chocolates, ...laserBlocks, ...seeds].map((x) => [x[0], x[2]]));
    const found = await askScan(raw, { pieces: all.map((p) => ({ id: p.piece_id, no: p.piece_no, type: p.piece_type, batch: p.piece_type === 'chocolate' ? p.batch_no : null, barcode: bar.get(p.piece_id), code: p.code, machine: p.machine, run: p.run })),
      packets: scanPackets(packets, pcodes), batches: batches.map(scanBatch) });
    return replyOf(found, (h) => {
      if (h.t === 'piece') { const p = all.find((x) => x.piece_id === h.id)!; return { key: h.id, no: p.piece_no, hint: { machine: p.machine, run: p.run, size: p.length }, facts: facts(p), pick: () => addPick(p) }; }
      if (h.t === 'packet') { const b = packets!.find((x) => x.id === h.id)!; const { free, left } = packetFree(b.items.filter((i) => !issuedIds.has(i.id) && !picked.some((p) => p.piece_id === i.id)), home);
        const line = factsText({ pcs: free.length, h: avgOf(free.map((i) => i.height)), ...ctStats(free), where: boxPlace(b.in_box_no) });
        return { key: h.id, no: b.box_no, hint: pcodes[h.id], facts: line, pick: () => { if (!free.length) return { ok: false, text: `${packetTitle(pcodes[h.id], b.box_no)}: ${left ? `nothing to issue, ${left}` : 'every piece is already in the list or issued'}` };
          pickPacket(b, free); return { ok: true, text: `Added ${packetText(pcodes[h.id], b.box_no)} · ${free.length} pcs${left ? ` (left out: ${left})` : ''} · ${routeText(route(boxPlace(b.in_box_no)))}` }; } }; }
      const b = batches.find((x) => x.id === h.id)!;   // separated: its loose pieces go together and come back to the batch
      return { key: h.id, no: b.batch_no ?? 'Batch', hint: batchHint(b), facts: `Separated · ${batchFacts(b, LAB)}`, pick: () => {
        if (batchId === b.id) return { ok: false, text: 'The pieces of this batch are already in the list' };
        if (picked.length) return { ok: false, text: 'The pieces of a batch go on their own issue. Finish or empty this list first.' };
        router.push(`/laser?pieces=${b.id}`); return { ok: true, done: true, text: `Picked the pieces of ${batchTitle(b, 'the batch')}` }; } };
    }, 'not available for the laser');
  };
  if (!person) return null;
  // laser operators straight from the server (0148: active laser staff, with their shift); current shift first
  const shiftNow = currentShift(); const ops = byShift(laser.operators, shiftNow);
  const opsMain = ops.filter((o) => onShift(o, shiftNow) || o.id === to);
  const opsShown = allOps || !opsMain.length ? ops : opsMain; const opsHidden = ops.length - opsMain.length;
  const sum = picked.reduce((s, p) => s + Number(p.weight ?? 0), 0);
  // all picked pieces are one batch's, weighed only together at end cycle: that weight is the total
  const together = forBatch && picked.length === batchPicks(forBatch).length && picked.every((p) => p.weight == null && p.batch_no === (forBatch.batch_no ?? null)) ? forBatch.weight_now ?? forBatch.last_cycle?.output_weight ?? null : null;
  const total = Number(together ?? sum); const lots = picked.map((p) => ({ weight: p.weight, lot: lotOf(p.piece_id) }));
  const totalText = together == null && lots.some((x) => x.lot || !(Number(x.weight) > 0)) ? ctText(weigh(lots)) : `${total.toFixed(3)} ct`;   // weighed with others (0178), or not at all: never 0.000 ct
  // entering weight (0194): filled in when exactly known, typed from the scale when not
  const ctKey = lotKey(picked.map((p) => p.piece_id)); const known = knownCt(lots, together); const ctText0 = ctFor(typedCt, ctKey, known); const ct = ctValue(ctText0);
  const go = () => {
    setErr(null);
    if (!picked.length) return setErr('Add at least one piece.');
    if (ct === null) return setErr('Enter the entering weight (ct) of this lot.');
    if (!to) return setErr(outside ? 'Choose the outside party.' : 'Choose the laser operator.');
    const bad = badAim(procs, aim) ?? issueProblem(procs, types, aims); if (bad) return setErr(bad);
    if (!forBatch && mixed && homes.some(Boolean)) return setErr(`${batchTitle(homes.find(Boolean)!, 'A batch')}: the pieces of a batch go on their own issue. Take the others off this list.`);
    if (lotBatch?.route?.acid) return setErr('These pieces were polished and are not boiled in acid yet. Do the acid boiling first.');
    if (again && !why.trim()) return setErr('Say why it goes to the laser again.');
    setSigning(true);
  };
  if (issued) return <Issued type="laser" ids={[issued.id]} what={issued.what} route={issued.route} done={done} labels={issued.labels} warn={issued.warn} />;
  return (
    <div className="space-y-4">
      <DraftBar draft={DK} />
      <HeldLeftOut batches={[batchId, jobBatch?.id].filter((x): x is string => !!x)} pieces={Object.values(fromPkt).flatMap((v) => v.box.items.map((i) => i.id))} released={() => location.reload()} />
      <section className="rounded-2xl bg-white p-4 shadow-sm" aria-label="Find pieces">
        <ScanField onCode={addScanned} start={pieces ? scan : undefined} count={picked.length} value={q} onText={setQ} placeholder="Scan, or type no., carat or size (1.25, 4.6, 200-250)" label="Search pieces" autoFocus />
        <PacketPicker q={q} packets={packets} codes={pcodes} taken={new Set([...picked.map((p) => p.piece_id), ...issuedIds])} home={home} onPick={pickPacket} />
        {oldBatches.length > 0 && <ul className="mt-1 divide-y divide-slate-100 rounded-xl border border-slate-200" aria-label="Older batches found">{oldBatches.map((b) => (
          <li key={b.id}><Link href={`/laser?pieces=${b.id}`} className="flex min-h-14 items-center justify-between gap-2 px-3 py-2">
            <span><span className="mr-2 rounded ui-solid px-1.5 py-0.5 text-[10px] font-bold uppercase">batch</span><PeCode no={b.batch_no ?? 'New batch'} hint={batchHint(b)} now /> · {(b.cells ?? []).filter((c) => c.piece_type === 'block' && c.piece_id).length} pcs
              <span className="block text-xs text-slate-500">After cycle {lastCycleNo(b)} · separated, in the lab</span></span>
            <span className="font-semibold text-slate-900">Pick all →</span></Link></li>))}</ul>}
        {trialOut > 0 && <p role="note" className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">{trialRejectNote(trialOut)}</p>}
        {results.length > 0 && <ul className="mt-1 max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
          {results.map((r) => <li key={r.piece_id}><button className="min-h-14 w-full px-3 py-2 text-left" onClick={() => { setPicked((p) => [...p, r]); setQ(''); }}>
            <KindPill kind={kindOf(r.piece_type)} className="mr-2" />
            {issueRank(r.box) === 0 && <span className="mr-2 rounded bg-slate-500/10 px-1.5 py-0.5 text-[10px] font-bold text-slate-900">issue first</span>}
            <PeCode no={r.piece_no} hint={{ ...at(r), size: r.length }} /><span className="block break-words text-sm text-slate-600">{facts(r)}</span>{(r.batch_no || r.length) && <span className="block text-xs text-slate-500">{[r.batch_no, r.length ? `${r.length}×${r.width ?? '—'} mm` : null].filter(Boolean).join(' · ')}</span>}</button></li>)}
        </ul>}
        {q.trim().length >= 2 && !results.length && !oldBatches.length && <p className="mt-2 text-sm text-slate-500">No available piece for {op === 'pkt' ? 'PKT (final chocolates and blocks)' : 'facing (chocolates between cycles and blocks)'}.</p>}
        <ul className="mt-3 divide-y divide-slate-100">
          {picked.map((p) => <li key={p.piece_id} className="flex items-center justify-between gap-2 py-2 text-sm"><span className="min-w-0"><PeCode no={p.piece_no} hint={{ ...at(p), size: p.length }} /><span className="block break-words text-slate-600">{facts(p)}</span>{!sameStart && p.piece_type !== 'seed' && <SeedStartLine s={starts[p.piece_id]} />}</span>
            <button className="h-10 px-3 text-red-600" onClick={() => { setDropped((d) => [...d, p.piece_id]); setPicked((x) => x.filter((y) => y.piece_id !== p.piece_id));
              setFromPkt((f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, { ...v, ids: v.ids.filter((id) => id !== p.piece_id) }]))); }} aria-label={`Remove ${p.piece_no}`}>✕</button></li>)}
        </ul>
      </section>
      <section className="space-y-3" aria-label="Process">
        <h2 className="font-semibold">Process</h2>
        <div className="grid gap-2" role="group" aria-label="Usual groups">
          {PRESETS.filter((x) => presetFits(x, types)).map((x) => { const on = presetOf(procs, types, done0) === x.id; return <button key={x.id} type="button" onClick={() => setProcs(on ? [] : x.procs)} aria-pressed={on}
            className={`press min-h-12 rounded-xl px-4 py-2 text-left font-semibold ${on ? 'ui-picked' : 'border border-slate-200 bg-white'}`}>{[...needed(x.procs, types, done0), x.name].join(' + ')}</button>; })}
        </div>
        <p className="text-sm text-slate-600">Or one by one:</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Process">
          {LASER_PROCESSES.map((pr) => <button key={pr} type="button" disabled={must.includes(pr)} onClick={() => setProcs((x) => (x.includes(pr) ? x.filter((y) => y !== pr) : [...x, pr]))} aria-pressed={procs.includes(pr)}
            className={`h-11 rounded-xl px-4 font-semibold ${procs.includes(pr) ? 'ui-picked' : 'border border-slate-200 bg-white'}`}>{pr}</button>)}
        </div>
        {must.length > 0 && <p className="text-sm text-slate-600">A chocolate that is sliced needs {must.join(' and ')} first: added by itself.</p>}
        <AimFields procs={procs} v={aim} set={(x) => { if (x.face !== undefined) setFace(x.face); if (x.seed !== undefined) setSr(x.seed); if (x.n !== undefined) setPer(x.n); }} note={avg && <>
          <p>Average of the picked pieces: <b className="tabular-nums">{avg.um} µm</b>{face == null || aims.face === avg.um ? '' : <> · <button type="button" onClick={() => setFace(null)} className="min-h-11 font-semibold underline">Use the average</button></>}</p>
          {low > 0 && <p className="text-amber-900">{low} of {heights.length} {low === 1 ? 'piece is' : 'pieces are'} lower than that already. <button type="button" onClick={() => setFace(String(avg.low))} className="min-h-11 font-semibold underline">Use the lowest: {avg.low} µm</button></p>}</>} />
        {sameStart && <SeedStartLine s={starts[grown[0].piece_id]} />}
      </section>
      {again && <WhyAgain dept="laser" before={again} why={why} setWhy={setWhy} must />}
      {!forBatch && !picked.length && (floor?.batches ?? []).some((b) => piecesInLab(b) && recentEnd(b)) && (
        <section className="rounded-2xl bg-white p-4 shadow-sm" aria-label="Pieces of a batch">
          <h3 className="mb-2 font-semibold">Pieces of a batch</h3>
          <ul className="divide-y divide-slate-100">{(floor?.batches ?? []).filter((b) => piecesInLab(b) && recentEnd(b)).map((b) => (
            <li key={b.id}><Link href={`/laser?pieces=${b.id}`} className="flex min-h-14 items-center justify-between gap-2 py-2">
              <span><PeCode no={b.batch_no ?? 'Batch'} hint={batchHint(b)} now /> · {(b.cells ?? []).filter((c) => c.piece_type === 'block' && c.piece_id).length} pcs
                <span className="block text-xs text-slate-500">After cycle {lastCycleNo(b)} · separated, in the lab</span></span>
              <span className="font-semibold text-slate-900">Pick all →</span></Link></li>))}</ul>
        </section>)}
      {picked.length > 0 && <section className="rounded-2xl bg-white p-4 shadow-sm" aria-label="Weight"><EnteringCt value={ctText0} known={known} onChange={(v) => setTypedCt({ key: ctKey, v })} /></section>}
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
              className={`min-h-12 rounded-xl px-4 text-left font-semibold ring-1 ring-inset ${to === o.id ? 'ui-picked' : onShift(o, shiftNow) ? 'bg-white text-slate-900 ring-slate-300' : 'bg-white text-slate-600 ring-slate-300'}`}>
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
          <input className={input} {...nk} placeholder="Rate" value={rate} onChange={(e) => setRate(e.target.value)} />
        </div>}
        <input className={input} placeholder="Remarks (e.g. H.T. OK)" aria-label="Remarks" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </section>
      {forBatch && <p className="rounded-xl bg-slate-500/10 px-3 py-2 text-sm text-slate-900 ring-1 ring-inset ring-slate-300" role="note">Loose pieces of <b>{batchTitle(forBatch, 'the batch')}</b> after cycle {lastCycleNo(forBatch)}: they come back to this batch, and the heights after the laser become the next start heights.</p>}
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      {/* the count and the Issue button stay in reach at the bottom while scrolling (owner 21-12-2026); above the floating bottom bar on a phone (24-12-2026) */}
      <div className="ui-nest kb-unstick solid-bar sticky bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] z-20 space-y-1.5 rounded-2xl bg-white p-2 shadow-lg ring-1 ring-slate-900/10 lg:bottom-3">
        <p className="px-2 text-sm font-semibold" aria-live="polite">{picked.length} pcs · {totalText}{together != null ? ' (weighed together)' : ''}{ct !== null && ct !== Number(known) ? ` · ${ct} ct on the scale` : ''}</p>
        {picked.length > 0 && <div className="px-2" aria-label="Route"><RouteLine r={route(boxPlaces(picked.map((p) => p.box ?? boxOf(p.piece_id))))} /></div>}
        <button onClick={go} disabled={!picked.length || ct === null} className="h-14 w-full rounded-2xl btn-liquid text-lg font-semibold disabled:opacity-50">Issue {picked.length} pcs · sign with PIN</button>
      </div>
      {signing && <TwoSignOff first={outside ? undefined : { title: 'Taken by (laser)', signer: to, allowedRoles: ['laser'] }} second={{ title: 'Handed over by (lab)' }} onCancel={() => setSigning(false)} onSigned={async (taker) => {
        const jobId = uuid();
        await act('laser.issue', { job_id: jobId, operation: op, person_id: outside ? null : to, party_id: outside ? to : null,
          challan_no: outside ? challan.trim() || null : null, rate_basis: outside ? basis : null, rate: outside && rate ? Number(rate) : null, total_ct: ct,
          gate_out_at: outside ? new Date().toISOString() : null, notes: notes.trim() || null, processes: procs, ...Object.fromEntries(Object.entries(aimSaved(procs, aims)).filter(([k, v]) => v != null || (k === 'sr_target_um' && aimsFor(procs).seed))), taken_by: taker?.id ?? null,
          pieces: picked.map((p) => ({ ...p, input_id: uuid() })), ...(jobBatch ? { batch_id: jobBatch.id } : {}), ...(again ? { rework: { no: again.no, why: why.trim() } } : {}) }, person.id, undefined, undefined, { draft: DK });
        // a partial packet issue: the packet moves on to its next letters (-A issued, -B stays); a retry never moves them twice (expect_seq)
        const live = Object.fromEntries(Object.entries(fromPkt).map(([k, v]) => [k, { ...v, ids: v.ids.filter((id) => picked.some((p) => p.piece_id === id)) }]));
        const { splits, labels } = issueLabels(live, pcodes);
        const failed: string[] = [];   // the issue is saved; a packet whose split was refused keeps its letter: said, and no -A / -B label for it
        for (const sp of splits) { try { await act('packet.split', sp, person.id); } catch { failed.push(sp.box_id); } }
        dropPacketCodes(splits.map((x) => x.box_id));
        setSigning(false);
        setIssued({ id: jobId, what: `${picked.length} pcs · ${ct} ct`, route: route(boxPlaces(picked.map((p) => p.box ?? boxOf(p.piece_id)))), labels: weighedLabels(labels.filter((l) => !failed.includes(l.group)), picked.map((p) => p.piece_no ?? null), ct),
          warn: splitWarning(failed.map((id) => live[id]?.box.box_no)) });
      }} />}
    </div>
  );
}
