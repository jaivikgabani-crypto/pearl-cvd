'use client';
// Issue to polish (owner 05-12-2026), laid out like the laser: pick pieces (a batch waiting after its cycle, or scan seeds / blocks from stock),
// choose the side for the whole job, change it per piece where it differs (e.g. 9 × growth side, 1 × both sides), who takes it, one PIN.
// Growth side is the usual after a cycle; thin seed plates from stock default to both sides; seed side when the seed side is dull.
import { KindPill, kindOf } from '@/components/KindPill';
import { peShown, peText } from '@/lib/peNames';
import { PeCode } from '@/components/PeCode';
import { useDraftState } from '@/lib/drafts';
import DraftBar from '@/components/DraftBar';
import EnteringCt from '@/components/EnteringCt';
import { ctFor, ctValue, knownCt, lotKey } from '@/lib/enteringCt';
import { useEffect, useMemo, useRef, useState } from 'react';
import Issued from '@/components/Issued';
import ScanField from '@/components/ScanField';
import RouteLine from '@/components/RouteLine';
import { replyOf, type ScanReply } from '@/components/ScanChoice';
import { avgOf, ctStats, ctText, factsText, weigh } from '@/lib/facts';
import { batchFacts, batchStats } from '@/lib/lotFacts';
import { boxPlace, boxPlaces, LAB, place, type Route, routeText } from '@/lib/route';
import { askScan, scanBatch, scanPackets } from '@/lib/scanAsk';
import { TwoSignOff } from '@/components/SignOff';
import WhyAgain from '@/components/WhyAgain';
import { repeats } from '@/lib/passes';
import { act, type Batch, batchHint, batchTitle, type Pieces } from '@/lib/floor';
import { layoutVer } from '@/lib/layout';
import { uuid } from '@/lib/outbox';
import { partText, type PolishBatch, type PolishJob, SIDES, type Side, sidesText } from '@/lib/polish';
import { trialRejectNote, trialRejects, withoutTrialRejects } from '@/lib/trialReject';
import { useSession } from '@/lib/session';
import { pickedOr, staffFor, staffName } from '@/lib/staff';
import { fromShortCode, shortCode } from '@/lib/shortcode';
import { numMatch } from '@/lib/numMatch';
import { batchName, nameMatch, batchText } from '@/lib/batchName';
import PacketPicker from '@/components/PacketPicker';
import { dropPacketCodes, issueLabels, type PBox, packetFree, type PItem, packetText, packetTitle, splitWarning, weighedLabels, useBoxOf, useLotOf, usePacketBoard, usePacketCodes } from '@/lib/packets';

interface Pick { key: string; batch_id: string | null; batch_no: string | null; /** machine + run (owner 10-12-2026) */ name?: string | null; cell_no: number | null; type: 'seed' | 'block'; piece_id: string | null;
  /** the numbers it was picked with (0153) */ ver?: number; no: string; code: string | null; before: number | null; side: Side | null /* null = the job's side */ }
const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';

/** batch pieces that can go now (not held); of a batch that went in part, those still to go */
function batchPicks(b: PolishBatch): Pick[] {
  const now = b.now_heights ?? b.last_cycle?.final_heights ?? {};
  return [...(b.cells ?? [])].sort((x, y) => x.cell_no - y.cell_no).map((c) => ({ key: `${b.id}:${c.cell_no}`, batch_id: b.id, batch_no: b.batch_no, name: b.ident_run ? batchTitle(b) : null, cell_no: c.cell_no,
    type: c.piece_type, piece_id: c.piece_id ?? null, ver: layoutVer(b), no: c.piece_no, code: null, before: now[String(c.cell_no)] ?? null, side: null }));
}
/** every piece a search or a scan may add: the polished ones of such a batch too, for one more pass */
const allPicks = (b: PolishBatch): Pick[] => (b.rest ? batchPicks({ ...b, cells: [...(b.cells ?? []), ...b.rest.polished] }) : batchPicks(b));

export default function PolishIssue({ waiting: due, polished = [], pieces: inStock, preselect, packet = null, ready = true, out = [], done, scan }: { /** in the Lab, polished already since the last cycle: found by scan or search, never listed */ polished?: Batch[]; /** a label scanned on the Polish page */ scan?: string; waiting: PolishBatch[]; pieces: Pieces | null; preselect?: string | null; /** a packet to add with every piece, from its own page */ packet?: string | null; /** the batches are read from the server, not only from this phone */ ready?: boolean; /** what is at polish now: those pieces are not in the packet to issue */ out?: PolishJob[]; done: () => void }) {
  const DK = `polish-issue:${preselect ?? packet ?? 'any'}`;   // form draft on this phone (owner 16-12-2026)
  const waiting = useMemo((): PolishBatch[] => [...due, ...polished.filter((b) => !due.some((x) => x.id === b.id))], [due, polished]);
  const { person, boot } = useSession();
  // 0209: what came out of a trial run is REJECT: neither loose, from a packet, nor from its batch
  const { pieces, n: trialOut } = useMemo(() => withoutTrialRejects(inStock), [inStock]); const trial = useMemo(() => trialRejects(inStock), [inStock]);
  const [jobSide, setJobSide] = useDraftState<Side>(DK, 'jobSide', 'growth');
  const [issued, setIssued] = useState<{ ids: string[]; what: string; route: Route; labels?: ReturnType<typeof issueLabels>['labels']; warn?: string | null } | null>(null);   // challan offer after issue (owner 09-12-2026)
  // packet-based handover (owner 20-12-2026): pick a whole packet or some of its blocks; a partial issue splits it into -A / -B
  const board = usePacketBoard(); const away = useMemo(() => new Set(out.flatMap((j) => j.pieces.map((p) => p.piece_id))), [out]);
  const packets = useMemo(() => board?.map((b) => ({ ...b, items: [...b.items, ...(b.seeds ?? [])].filter((i) => !away.has(i.id) && !trial.has(i.id)) })) ?? null, [board, away, trial]);   // seeds kept with the blocks go too
  const pcodes = usePacketCodes((packets ?? []).map((b) => b.id));
  const [fromPkt, setFromPkt] = useState<Record<string, { box: PBox; ids: string[] }>>({});
  const [pickedAll, setPicked] = useDraftState<Pick[]>(DK, 'picked', () => { const b = waiting.find((x) => x.id === preselect); return b ? batchPicks(b) : []; });
  // a pick from before the numbers of its batch changed is dropped: pick it again by its new number
  const picked = pickedAll.filter((p) => { const b = p.batch_id ? waiting.find((x) => x.id === p.batch_id) : null; return !b || layoutVer(b) === (p.ver ?? 0); });
  const [q, setQ] = useState(''); const [toPick, setTo] = useDraftState(DK, 'to', ''); const [notes, setNotes] = useDraftState(DK, 'notes', '');
  const [err, setErr] = useState<string | null>(null); const [signing, setSigning] = useState(false);
  const [typedCt, setTypedCt] = useDraftState<Record<string, { key: string; v: string }>>(DK, 'ct', {});   // entering weight of each job as typed
  const [override, setOverride] = useDraftState(DK, 'override', ''); const [why, setWhy] = useDraftState(DK, 'why', '');
  const eff = (p: Pick): Side => p.side ?? jobSide;
  const taken = new Set(picked.map((p) => p.key));

  const stock = useMemo(() => [
    ...[...(pieces?.blocks ?? []), ...(pieces?.finished ?? [])].map((r) => ({ type: 'block' as const, r })), ...(pieces?.seeds ?? []).map((r) => ({ type: 'seed' as const, r }))], [pieces]);
  const stockPick = (type: 'seed' | 'block', r: (typeof stock)[number]['r']): Pick => ({ key: `s:${r[0]}`, batch_id: null, batch_no: null, name: r[8] || r[9] ? batchName(r[8], r[9]) : null, cell_no: null, type, piece_id: r[0],
    no: r[1], code: shortCode(type, r[2]), before: r[6], side: type === 'seed' && jobSide === 'growth' ? 'both' : null });   // thin seed plates: both sides
  const results = useMemo(() => {
    const t = q.trim().toLowerCase(); if (t.length < 2) return [];
    const code = fromShortCode(q).toLowerCase();
    const cells = waiting.flatMap(allPicks).filter((p) => !taken.has(p.key) && !trial.has(p.piece_id ?? '') && (p.no.toLowerCase().includes(t) || (p.batch_no ?? '').toLowerCase().includes(t) || (p.name ?? '').toLowerCase().replace(/[\s/-]+/g, ' ').includes(t.replace(/[\s/-]+/g, ' ')) || (p.code ?? '').toLowerCase() === t || numMatch(q, p.before))).slice(0, 15);
    const st = stock.filter(({ r }) => !taken.has(`s:${r[0]}`) && ((/[a-z]/i.test(q) && !!(r[8] || r[9]) && nameMatch(q, batchText(r[8], r[9]))) || r[1].toLowerCase().includes(t) || r[2] === q.trim() || r[1].toLowerCase() === code
      || (shortCode('block', r[2]) ?? '').toLowerCase() === t || (shortCode('seed', r[2]) ?? '').toLowerCase() === t || numMatch(q, r[3], r[4], r[5], r[6]))).slice(0, 20).map(({ type, r }) => stockPick(type, r));
    return [...cells, ...st];
  }, [q, waiting, stock, picked, jobSide, trial]);   // eslint-disable-line react-hooks/exhaustive-deps
  const has = (id: string) => picked.some((p) => p.piece_id === id); const home = useMemo(() => new Set(waiting.flatMap(allPicks).map((p) => p.piece_id).filter((x): x is string => !!x)), [waiting]);
  const pickPacket = (box: PBox, items: PItem[]) => {
    // blocks the laser separated lie in a packet but still belong to their batch: they go as pieces of that batch (0175 audit, PKT-35 was refused)
    const cells = new Map(waiting.flatMap(allPicks).filter((p) => p.piece_id).map((p) => [p.piece_id!, p]));
    const list = items.filter((i) => !has(i.id)).map((i): Pick => cells.get(i.id) ?? ({ key: `s:${i.id}`, batch_id: null, batch_no: null, name: i.machine || i.run ? batchName(i.machine, i.run) : null, cell_no: null,
      type: i.type ?? 'block', piece_id: i.id, no: i.no, code: i.code, before: i.height, side: i.type === 'seed' && jobSide === 'growth' ? 'both' : null }));
    add(list); setFromPkt((f) => ({ ...f, [box.id]: { box, ids: [...new Set([...(f[box.id]?.ids ?? []), ...list.map((x) => x.piece_id!)])] } })); setQ('');
  };
  const add = (p: Pick | Pick[]) => setPicked((x) => [...x, ...(Array.isArray(p) ? p : [p]).filter((y) => !x.some((z) => z.key === y.key))]);
  // opened from a packet's own page: every piece that can go is in the list (once; what is taken off stays off)
  const [said, setSaid] = useState<{ n: number; left: string } | null>(null); const came = useRef(false); const src = packet ? packets?.find((b) => b.id === packet) : null;
  useEffect(() => {
    if (!src || !pieces || !ready || came.current) return; came.current = true;
    const { free, left: kept } = packetFree(src.items, home); const gone = (board?.find((b) => b.id === src.id)?.items ?? []).filter((i) => away.has(i.id)).length; const left = [kept, gone && `${gone} at polish already`].filter(Boolean).join(', ');
    setSaid({ n: free.length, left }); if (free.length) pickPacket(src, free);
  }, [src, pieces, ready]);   // eslint-disable-line react-hooks/exhaustive-deps
  // where a piece is taken from now, and the way it goes (owner 23-12-2026)
  const boxOf = useBoxOf(); const boxAt = (p: Pick) => (p.batch_id ? null : boxOf(p.piece_id ?? '')); const wt = useMemo(() => new Map(stock.map(({ r }) => [r[0], r[3]])), [stock]);
  const route = (from: string): Route => ({ from, to: place('Polish', boot ? staffName(boot, pickedOr(staffFor(boot, ['polish']), toPick)) ?? 'choose who' : null), purpose: `Polish, ${(picked.length ? sidesText(picked.map(eff)) : sidesText([jobSide])).toLowerCase()}` });
  const lotOf = useLotOf(); const ctOf = (p: Pick) => ({ weight: p.piece_id ? wt.get(p.piece_id) : null, lot: lotOf(p.piece_id) }); const sum = weigh(picked.map(ctOf));
  const facts = (p: Pick, where = true) => factsText({ one: true, h: p.before, ...ctStats([ctOf(p)]), where: where ? boxPlace(boxAt(p)) : null });
  const addPick = (p: Pick): ScanReply => { const name = peText(peShown(p.no));
    if (taken.has(p.key)) return { ok: false, text: `${name} is already in the list` };
    add(p); return { ok: true, text: `Added ${name} · ${facts(p, false)} · ${routeText(route(boxPlace(boxAt(p))))}` }; };
  // one set of label rules for every screen (lib/scanResolve): a piece, a packet, or the slip of the chocolate = its whole separated batch
  const addScanned = async (raw: string): Promise<ScanReply> => {
    const cells = waiting.flatMap(allPicks); const inBatch = new Set(cells.map((c) => c.piece_id)); const picks = [...cells, ...stock.filter(({ r }) => !inBatch.has(r[0])).map(({ type, r }) => stockPick(type, r))];
    const row = new Map(stock.map(({ r }) => [r[0], r])); const barcode = new Map<string, string | null>(waiting.flatMap((b) => (b.cells ?? []).map((c) => [`${b.id}:${c.cell_no}`, c.barcode ?? null] as const)));
    const found = await askScan(raw, { pieces: picks.map((p) => { const r = p.batch_id ? undefined : row.get(p.piece_id!); const bar = p.batch_id ? barcode.get(p.key) : r?.[2]; const b = p.batch_id ? waiting.find((x) => x.id === p.batch_id) : null;
      return { id: p.piece_id ?? p.key, no: p.no, type: p.type, barcode: bar, code: p.code ?? shortCode(p.type, bar), machine: b ? b.ident_machine : r?.[8], run: b ? b.ident_run : r?.[9] }; }),
      packets: scanPackets(packets, pcodes), batches: waiting.map(scanBatch) });
    return replyOf(found, (h) => {
      if (h.t === 'piece') { const p = picks.find((x) => (x.piece_id ?? x.key) === h.id)!; return { key: h.id, no: p.no, facts: facts(p), pick: () => addPick(p) }; }
      if (h.t === 'packet') { const b = packets!.find((x) => x.id === h.id)!; const { free, left } = packetFree(b.items.filter((i) => !has(i.id)), home);
        const line = factsText({ pcs: free.length, h: avgOf(free.map((i) => i.height)), ...ctStats(free), where: boxPlace(b.in_box_no) });
        return { key: h.id, no: b.box_no, hint: pcodes[h.id], facts: line, pick: () => { if (!free.length) return { ok: false, text: `${packetTitle(pcodes[h.id], b.box_no)}: ${left ? `nothing to issue, ${left}` : 'every piece is already in the list'}` };
          pickPacket(b, free); return { ok: true, text: `Added ${packetText(pcodes[h.id], b.box_no)} · ${free.length} pcs${left ? ` (left out: ${left})` : ''} · ${routeText(route(boxPlace(b.in_box_no)))}` }; } }; }
      const b = waiting.find((x) => x.id === h.id)!; const list = batchPicks(b).filter((p) => !taken.has(p.key));
      return { key: h.id, no: b.batch_no ?? 'Batch', hint: batchHint(b), facts: `Whole batch · ${batchFacts(b, LAB)}`, pick: () => { if (!list.length) return { ok: false, text: `${batchTitle(b)} is already in the list` };
        add(list); return { ok: true, text: `Added ${batchTitle(b)} · ${batchFacts(b)} · ${routeText(route(LAB))}` }; } };
    }, 'not in stock or in a batch waiting for polish');
  };
  if (!person || !boot) return null;

  const groups = [...new Set(picked.map((p) => p.batch_id ?? ''))];
  // polished before since its last cycle (0173): this is one more pass, with its reason
  const repeat = (g: string) => { const b = waiting.find((x) => x.id === g); return !b?.rest || picked.some((p) => p.batch_id === g && b.rest!.polished.some((c) => c.cell_no === p.cell_no)); };   // the other half of a batch goes for its first time
  const before = (g: string) => (g && repeat(g) ? repeats(waiting.find((b) => b.id === g)?.route?.steps, 'polish') : null); const again = groups.map(before).find(Boolean) ?? null;
  // owner 19-12-2026: only polish people take pieces to polish (the owner never)
  const workers = staffFor(boot, ['polish']); const to = pickedOr(workers, toPick);
  const summary = picked.length ? sidesText(picked.map(eff)) : '';
  // entering weight of each job (0194): compulsory; filled in only when exactly known
  const jobCt = groups.map((g) => {
    const list = picked.filter((p) => (p.batch_id ?? '') === g); const b = waiting.find((x) => x.id === g);
    const known = knownCt(list.map(ctOf), b && !b.rest && !b.laser && (b.cells ?? []).length === list.length ? b.weight_now : null);
    const key = lotKey(list.map((p) => p.key)); const value = ctFor(typedCt[g], key, known);
    return { g, key, known, value, ct: ctValue(value), label: groups.length > 1 ? `Entering weight (ct) · ${g ? peText(peShown(list[0].batch_no ?? 'Batch', b ? batchHint(b) : undefined)) : 'stock pieces'}` : 'Entering weight (ct)' };
  });
  const noCt = picked.length > 0 && jobCt.some((x) => x.ct === null);
  // the footer says what the scale read when it is not the figure on record
  const typedWt = picked.length && !noCt && jobCt.some((x) => x.ct !== Number(x.known)) ? Math.round(jobCt.reduce((s, x) => s + x.ct!, 0) * 1000) / 1000 : null;
  const plainAdmin = person.role === 'admin' && !boot.people.find((p) => p.id === person.personId)?.owner;
  const go = () => {
    setErr(null);
    if (!picked.length) return setErr('Add at least one piece.');
    if (noCt) return setErr('Enter the entering weight (ct) of each job.');
    if (!to) return setErr('Choose who takes it to polish.');
    if (groups.some((g) => repeat(g) && waiting.find((b) => b.id === g)?.route?.acid)) return setErr('These pieces were polished and are not boiled in acid yet. Do the acid boiling first.');
    if (again && !why.trim()) return setErr('Say why it goes to polish again.');
    setSigning(true);
  };
  const send = async (taker: string | null) => {
    const toName = staffName(boot, taker); const ids: string[] = []; let stockJob = ''; const sent: { nos: (string | null)[]; ct: number | null }[] = [];
    for (const g of groups) {   // one polish job per batch, and one for the stock pieces
      const list = picked.filter((p) => (p.batch_id ?? '') === g);
      const view = { batch_no: list[0].batch_no, to: toName, pieces: list.map((p, k) => ({ cell_no: p.cell_no ?? k + 1, type: p.type, piece_id: p.piece_id, no: p.no, code: p.code,
        side: eff(p), before: p.before, after: null, held: false, reason: null })) };
      const base = { job_id: uuid(), total_ct: jobCt.find((x) => x.g === g)!.ct, side: jobSide, issued_to: taker, notes: notes.trim() || null, count: list.length, summary: sidesText(list.map(eff)), view,
        override_reason: override.trim() || null, ...(before(g) ? { rework: { no: before(g)!.no, why: why.trim() } } : {}) };
      if (g) {
        const b = waiting.find((x) => x.id === g)!; const all = !b.rest && !b.laser && (b.cells ?? []).length === list.length;
        await act('polish.issue', { ...base, batch_id: g, layout_version: list[0].ver ?? 0, batch_no: list[0].batch_no, cells: all ? [] : list.map((p) => p.cell_no),
          piece_sides: Object.fromEntries(list.filter((p) => eff(p) !== jobSide).map((p) => [String(p.cell_no), eff(p)])) }, person.id, undefined, undefined, { draft: DK });
      } else {
        await act('polish.issue', { ...base, batch_id: null, pieces: list.map((p) => ({ piece_type: p.type, piece_id: p.piece_id, side: eff(p) })) }, person.id, undefined, undefined, { draft: DK });
      }
      ids.push(base.job_id); sent.push({ nos: list.map((p) => p.no), ct: base.total_ct }); if (!g) stockJob = base.job_id;   // the pieces of a packet are in this one
    }
    const live = Object.fromEntries(Object.entries(fromPkt).map(([k, v]) => [k, { ...v, ids: v.ids.filter((id) => picked.some((p) => p.piece_id === id)) }]));
    const { splits, labels } = issueLabels(live, pcodes);
    const failed: string[] = [];   // the issue is saved; a packet whose split was refused keeps its letter: said, and no -A / -B label for it
    for (const sp of splits) { try { await act('packet.split', sp, person.id); } catch { failed.push(sp.box_id); } }
    dropPacketCodes(splits.map((x) => x.box_id));
    setSigning(false);
    setIssued({ labels: sent.reduce((ls, s) => weighedLabels(ls, s.nos, s.ct), labels.filter((l) => !failed.includes(l.group))), warn: splitWarning(failed.map((id) => live[id]?.box.box_no)), ids, route: route(boxPlaces(picked.map(boxAt))), what: `${picked.length} pcs to ${staffName(boot, to) ?? toName ?? ''}${ids.length > 1 ? ` · ${ids.length} jobs` : ''}` });
  };

  if (issued) return <Issued type="polish" ids={issued.ids} what={issued.what} route={issued.route} done={done} labels={issued.labels} warn={issued.warn} />;
  return (
    <div className="space-y-4">
      <DraftBar draft={DK} />
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="mb-2 font-semibold">Side for the whole job</h2>
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="Side for the whole job">{SIDES.map((s) => (
          <button key={s.v} type="button" onClick={() => setJobSide(s.v)} aria-pressed={jobSide === s.v}
            className={`min-h-16 rounded-2xl border p-2 text-left transition-colors ${jobSide === s.v ? 'ui-picked' : 'border-slate-200 bg-white'}`}>
            <span className="block font-semibold leading-tight">{s.label}</span><span className="text-[11px] leading-tight opacity-75">{s.hint}</span></button>))}</div>
        <p className="mt-2 text-xs text-slate-500">A piece that needs a different side: change it in the list below.</p>
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <ScanField onCode={addScanned} start={pieces ? scan : undefined} count={picked.length} value={q} onText={setQ} placeholder="Scan, or type seed / block no., carat or size" label="Search pieces" />
        {said && src && <p role="status" className="mt-2 text-sm font-medium text-slate-700">{packetText(pcodes[src.id], src.box_no)}: {said.n ? `${said.n} pcs added${said.left ? `. Left out: ${said.left}` : ''}` : `nothing to issue${said.left ? `, ${said.left}` : ''}`}</p>}
        <PacketPicker q={q} packets={packets} codes={pcodes} taken={new Set(picked.map((p) => p.piece_id ?? ''))} home={home} onPick={pickPacket} />
        {trialOut > 0 && <p role="note" className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">{trialRejectNote(trialOut)}</p>}
        {results.length > 0 && <ul className="mt-1 max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
          {results.map((r) => <li key={r.key}><button className="min-h-14 w-full px-3 py-2 text-left" onClick={() => { add(r); setQ(''); }}>
            <KindPill kind={kindOf(r.type)} className="mr-2" />
            <PeCode no={r.no} /><span className="block text-xs text-slate-500">{r.batch_no ? `${r.name ? `${r.name} · ` : ''}${r.batch_no} · piece ${r.cell_no}` : 'stock'} </span><span className="block break-words text-sm text-slate-600">{facts(r)}</span></button></li>)}
        </ul>}
        {q.trim().length >= 2 && !results.length && <p className="mt-2 text-sm text-slate-500">No seed / block in stock or in a waiting batch matches.</p>}
        <WaitingBatches list={due.filter((b) => !picked.some((p) => p.batch_id === b.id))} onAdd={(b) => add(batchPicks(b))}
          facts={(b) => (b.laser ? factsText({ ...batchStats(b), ...ctStats(batchPicks(b).map(ctOf)) }) : batchFacts(b))} />

        {picked.length > 0 && <ul className="mt-3 divide-y divide-slate-100" aria-label="Pieces to polish">{picked.map((p) => (
          <li key={p.key} className="flex flex-wrap items-center gap-2 py-2">
            <span className="w-full min-w-0 text-sm sm:w-auto sm:flex-1"><PeCode no={p.no} />
              <span className="block text-xs text-slate-500">{p.batch_no ? `${p.name ? `${p.name} · ` : ''}${p.batch_no} · ${p.cell_no}` : `${p.name ? `${p.name} · ` : ''}stock ${p.type}`}</span><span className="block break-words text-xs text-slate-600">{facts(p)}</span></span>
            <span className="flex shrink-0 overflow-hidden rounded-lg border border-slate-200" role="group" aria-label={`Side for ${peShown(p.no).code}`}>{SIDES.map((s) => (
              <button key={s.v} type="button" aria-pressed={eff(p) === s.v} onClick={() => setPicked((x) => x.map((y) => (y.key === p.key ? { ...y, side: s.v === jobSide ? null : s.v } : y)))}
                className={`h-10 px-2 text-xs font-semibold ${eff(p) === s.v ? (s.v === jobSide ? 'ui-picked' : 'bg-amber-700 text-white') : 'bg-white text-slate-600'}`}>
                {s.v === 'growth' ? 'Growth' : s.v === 'seed' ? 'Seed' : 'Both'}</button>))}</span>
            <button className="ml-auto h-10 w-9 shrink-0 text-red-600 sm:ml-0" onClick={() => setPicked((x) => x.filter((y) => y.key !== p.key))} aria-label={`Remove ${peShown(p.no).code}`}>✕</button>
          </li>))}</ul>}
        <p className="mt-2 text-sm font-semibold" aria-live="polite">{picked.length} pcs{sum.ct != null && !sum.missing ? ` · ${ctText(sum)}` : ''}{typedWt !== null ? ` · ${typedWt} ct on the scale` : ''}{summary ? ` · ${summary}` : ''}{groups.length > 1 ? ` · ${groups.length} jobs` : ''}</p>
        {picked.length > 0 && <div aria-label="Route"><RouteLine r={route(boxPlaces(picked.map(boxAt)))} /></div>}
      </section>

      {again && <WhyAgain dept="polish" before={again} why={why} setWhy={setWhy} must />}
      {plainAdmin && <details className="rounded-2xl bg-white p-4 shadow-sm"><summary className="cursor-pointer text-sm font-medium text-slate-600">Admin override (pieces not faced)</summary>
        <p className="mt-2 text-xs text-slate-500">Only faced pieces go to polish. Give a reason to send unfaced pieces; it is logged with your PIN.</p>
        <input className={`${input} mt-2`} placeholder="Override reason" aria-label="Override reason" value={override} onChange={(e) => setOverride(e.target.value)} /></details>}
      {picked.length > 0 && <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm" aria-label="Weight">{jobCt.map((x) => (
        <EnteringCt key={x.g} label={x.label} value={x.value} known={x.known} onChange={(v) => setTypedCt((s) => ({ ...s, [x.g]: { key: x.key, v } }))} />))}</section>}
      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <select className={input} value={to} onChange={(e) => setTo(e.target.value)} aria-label="Given to">
          <option value="">{workers.length ? 'Given to (polish)…' : 'No active polish person: add one in Admin → People'}</option>
          {workers.map((o) => <option key={o.id} value={o.id}>{o.name}{o.role === 'polish' ? ' · polish' : ''}</option>)}
        </select>
        <input className={input} placeholder="Note (optional)" aria-label="Note" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </section>
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <button onClick={go} disabled={noCt} className="h-14 w-full rounded-2xl btn-liquid text-lg font-semibold disabled:opacity-50">Send {picked.length} pcs to polish · PIN</button>
      {signing && <TwoSignOff first={{ title: 'Taken by (polish)', signer: to, allowedRoles: ['polish'] }} second={{ title: 'Handed over by (lab)' }} onCancel={() => setSigning(false)}
        onSigned={async (taker) => send(taker?.id ?? to)} />}
    </div>);
}

/** "Waiting for polish" (floor 21-12-2026: 16+ batches were a wall of pills above the search): search + scan stay at the top of the card;
 *  this is a folded list under it, open by itself only for a few batches, one slim row per batch in a scrolling box */
function WaitingBatches({ list, onAdd, facts }: { list: PolishBatch[]; onAdd: (b: PolishBatch) => void; facts: (b: PolishBatch) => string }) {
  const [open, setOpen] = useState<boolean | null>(null);
  if (!list.length) return null;
  const shown = open ?? list.length <= 4;
  return (
    <div className="mt-3 rounded-xl border border-slate-200">
      <button type="button" aria-expanded={shown} onClick={() => setOpen(!shown)} className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left text-sm font-medium text-slate-700">
        <span>Waiting for polish · add a whole batch <span className="text-slate-500">({list.length})</span></span><span aria-hidden className="text-slate-500">{shown ? '▴' : '▾'}</span></button>
      {shown && <ul className="max-h-60 divide-y divide-slate-100 overflow-y-auto border-t border-slate-200" aria-label="Batches waiting for polish">{list.map((b) => (
        <li key={b.id}><button type="button" onClick={() => onAdd(b)} className="flex min-h-11 w-full items-center gap-2 px-3 text-left text-sm active:bg-slate-100">
          <span className="font-semibold text-slate-900" aria-hidden>+</span><span className="min-w-0 flex-1 py-1.5"><PeCode no={b.batch_no ?? 'Batch'} hint={batchHint(b)} now /><span className="block break-words text-xs text-slate-600">{partText(b) ? `${partText(b)} · ` : ''}{facts(b)}</span></span></button></li>))}</ul>}
    </div>);
}
