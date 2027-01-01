'use client';
// The pieces of Make a batch (owner 24-12-2026, 25-12-2026 one list instead of three tabs): every free piece in groups (back from polish first, then packets, runs and purchase lots).
// One tap puts a whole group or one piece on the holder; a group bigger than the free places gives the ones closest in height. Search, scan and four pills narrow it down.
import { rolesOfPieces, TRIAL_FROM_REJECT } from '@/lib/batchBoxes';
import { trialRejects } from '@/lib/trialReject';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { boxTitle, knownBox, roleOf } from '@/lib/boxRole';
import { useGun } from '@/lib/gun';
import { ctNum, ctText, weigh } from '@/lib/facts';
import { useBoxBoard, useBoxOf, useLotOf, usePacketCodes } from '@/lib/packets';
import { usePeNames } from '@/lib/peNames';
import { PeCode } from '@/components/PeCode';
import Scanner from '@/components/Scanner';
import { Empty, Pill } from '@/components/ui';
import { memItem } from '@/lib/answer';
import { STATUS_WORD } from '@/lib/adminFix';
import { type Pick, type PolishReturn, spreadText } from '@/lib/batchSources';
import { memGet } from '@/lib/db';
import { type Batch, batchHint, type Floor, hoursSince, type PieceRow, type Pieces } from '@/lib/floor';
import { flowCards, waitText } from '@/lib/flow';
import { joined, type Parents } from '@/lib/nextCycle';
import { batchCode } from '@/lib/peCode';
import { peShown } from '@/lib/peNames';
import { batchGroups, type Boxes, closest, isPolished, isYellow, oddHeight, packetGroup, packetNo, type StockGroup, stockGroups, wanted } from '@/lib/pickPieces';
import type { ScanHit } from '@/lib/scanRoute';
import { fromShortCode, labelBatch, normalizeScan } from '@/lib/shortcode';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

const ago = (iso: string) => { const h = hoursSince(iso); return h == null ? '' : h < 12 ? 'back today' : `back ${waitText(h)} ago`; };
const runName = (g: { machine: string | null; run: string | null }) => (g.run && /^[A-Z]{3}\d{2}/.test(g.run) ? batchCode(g.machine, g.run) : [g.machine, g.run].filter(Boolean).join(' · '));
const title = (g: StockGroup): string => (g.kind === 'live' ? peShown(g.no, batchHint(g.batch!)).code : g.kind === 'polish' ? (g.no ? peShown(g.no, { kind: 'batch', machine: g.machine, run: g.run }).code : g.run ? runName(g) : 'Mixed packet') : g.kind === 'box' ? peShown(g.no).code : g.kind === 'run' ? runName(g) : g.kind === 'lot' ? `Purchase ${g.no}` : g.name ?? '');
const NEAR = [null, 0.1, 0.2] as const;

export default function PieceSources({ floor, startFolded, live, parents, takeBatch, holderEmpty, pieces, seedSize, sizeFixed, used, room, roomFor, target, add }: { floor: Floor; /** a link put the pieces on already */ startFolded?: boolean; /** waiting batches (0206): their own pieces can go on again */ live: Batch[]; parents: Parents; /** a whole waiting batch onto an empty holder, on the places it had */ takeBatch: (b: Batch) => boolean; holderEmpty: boolean; pieces: Pieces | null; seedSize: number; /** the holder has pieces (or a size was typed): only pieces of that size are offered */ sizeFixed: boolean; used: Map<string, number>;
  /** free places on the holder */ room: number; /** … for these pieces: an empty holder takes their seed size */ roomFor: (list: Pick[]) => number; /** middle height of the pieces on the holder */ target: number | null; /** puts them on the holder; false = they could not be placed */ add: (list: Pick[], left: Pick[], from: string) => boolean }) {
  const { online } = useSession();
  const [raw, setRaw] = useState<PolishReturn[] | null>(() => memGet<PolishReturn[]>('polish_returns') ?? null); const [bad, setBad] = useState(false); const [boxes, setBoxes] = useState<Boxes>(() => memGet<Boxes>('piece_boxes') ?? {});
  useEffect(() => { if (!online) return; let live = true;
    void supabase().rpc('polish_returns').then(({ data, error }) => { if (!live) return; setBad(!!error); if (!error) { setRaw((data ?? []) as PolishReturn[]); memItem('polish_returns', data ?? []); } });
    // the packet a piece lies in: only its name, so a failed read changes nothing else
    const read = (t: 'seeds' | 'blocks') => supabase().from(t).select(`id, box:storage_boxes!${t}_box_id_fkey(box_no, name)`).eq('status', 'available').not('box_id', 'is', null).is('deleted_at', null).limit(1000);
    void Promise.all([read('seeds'), read('blocks')]).then((rs) => { if (!live || rs.some((r) => r.error)) return; const m: Boxes = {};
      for (const r of rs) for (const p of (r.data ?? []) as unknown as { id: string; box: { box_no: string; name: string | null } | null }[]) if (p.box) m[p.id] = { no: p.box.box_no, name: p.box.name }; setBoxes(m); memItem('piece_boxes', m); });
    return () => { live = false; }; }, [online]);
  const [q, setQ] = useState(''); const [polish, setPolish] = useState(false); const [type, setType] = useState<'seed' | 'block' | null>(null); const [near, setNear] = useState(0); const [yellow, setYellow] = useState(false); const [anySize, setAnySize] = useState(false);
  const [load, setLoad] = useState(false); const [max, setMax] = useState(3); const [open, setOpen] = useState<string | null>(null); const [scan, setScan] = useState(false); const [said, setSaid] = useState<{ t: string; /** null = nothing happened yet, only a hint */ ok: boolean | null; g?: StockGroup } | null>(null);
  const box = useRef<HTMLInputElement>(null); useGun(box, false); const board = useBoxBoard(); const boxOf = useBoxOf();
  const roles = useMemo(() => rolesOfPieces(board), [board]); const trial = useMemo(() => trialRejects(pieces), [pieces]); const fromReject = useCallback((id: string) => roles.get(id) === 'reject' || trial.has(id), [roles, trial]);
  const byId = useMemo(() => new Map((board ?? []).map((b) => [b.id, b.box_no])), [board]); const toBatch = (id: string) => roleOf(boxOf(id)) === 'loading';
  const taken = useMemo(() => new Set(used.keys()), [used]);
  const [direct, setDirect] = useState(false);
  // after a whole group went on, the list folds to one button so the holder and the weight are next (owner 31-12-2026)
  const [folded, setFolded] = useState(!!startFolded); const root = useRef<HTMLDivElement>(null); const shut = folded && used.size > 0 && !scan;
  const fold = () => { setSaid(null); setOpen(null); setQ(''); setMax(3); setFolded(true); requestAnimationFrame(() => { const el = root.current; if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start' }); }); };
  const stockOnly = useMemo(() => stockGroups(pieces, raw ?? [], boxes, taken), [pieces, raw, boxes, taken]);
  const waitingGroups = useMemo(() => batchGroups(live, new Set(flowCards(floor).filter((c) => c.stage === 'polished').map((c) => c.batch.id)), taken), [live, floor, taken]);
  const groups = useMemo(() => [...stockOnly, ...waitingGroups], [stockOnly, waitingGroups]);
  // polished first; a batch straight from its cycle is offered only behind "Direct from cycle" (and to a search or a scan)
  const offered = useMemo(() => [...stockOnly, ...waitingGroups.filter((g) => g.polished)], [stockOnly, waitingGroups]);
  const unpolished = waitingGroups.filter((g) => !g.polished);
  // the Loading Box: polished lots kept for a batch, grouped by their packet
  const inLoad = (pieces ? [...pieces.seeds, ...pieces.blocks] : []).filter((r) => !taken.has(r[0]) && toBatch(r[0])).length;
  const loading = load && pieces ? stockGroups({ ...pieces, seeds: pieces.seeds.filter((r) => toBatch(r[0])), blocks: pieces.blocks.filter((r) => toBatch(r[0])) }, [], boxes, taken) : null;
  const pkt = packetNo(q, byId); const asked = pkt ? packetGroup(pieces, boxes, taken, pkt) : null;
  const mixed = useMemo(() => { const all = groups.flatMap((g) => g.list); const y = all.filter((x) => isYellow(x.row[10])).length; return y > 0 && y < all.length; }, [groups]);
  const size = sizeFixed && !anySize && seedSize > 0 ? seedSize : null; const mm = target != null ? NEAR[near] : null;
  const list = asked ? [asked] : wanted(direct ? unpolished : loading ?? (q.trim() ? groups : offered), { q, polish: polish && !load && !direct, type, near: mm, target, yellow, size });
  // with a search or a height match the single pieces stand below, the closest first
  const single = (() => { if (asked || (!q.trim() && mm == null)) return []; const d = (x: Pick) => (target == null || !(Number(x.row[6]) > 0) ? 99 : Math.abs(Number(x.row[6]) - target)); return list.flatMap((g) => g.list).sort((a, b) => d(a) - d(b)).slice(0, 40); })();
  const n = list.reduce((k, g) => k + g.list.length, 0);
  const put = (g: StockGroup, name = title(g)) => {
    if (g.batch && holderEmpty && g.list.length === g.batch.cells.length) { if (takeBatch(g.batch)) fold(); return; }
    const { take, left } = closest(g.list, roomFor(g.list), target); if (take.length && add(take, left, name)) fold(); };
  const one = (x: Pick) => add([x], [], '');
  /** scan after scan, the camera stays open: a piece goes on the holder, a batch, lot or packet label offers its pieces, anything else says why not */
  const onCode = (c: string, whole: string) => {
    const pk = packetNo(whole, byId) ?? packetNo(c, byId); if (pk) { const g = packetGroup(pieces, boxes, taken, pk); if (g) { setSaid({ t: '', ok: true, g }); setQ(''); return { ok: true }; } }
    if (roleOf(normalizeScan(whole)) === 'loading') { setLoad(true); setSaid(null); setQ(''); return { ok: true }; }
    const named = labelBatch(whole); const qq = normalizeScan(named ?? whole) || c; const code = fromShortCode(qq); const is = (r: Pick['row']) => r[2] === qq || r[2] === code || r[1] === qq || r[1] === code;
    const hit = groups.filter((g) => !g.batch || !joined(g.batch)).flatMap((g) => g.list).find((x) => is(x.row)); const nm = (no: string) => peShown(no).code;
    if (hit) { if (room <= 0) { setSaid({ t: 'The holder is full. Take a piece out first.', ok: false }); return { ok: false }; } const ok = one(hit); setSaid(ok ? { t: `Added ${peShown(hit.row[1], { machine: hit.row[8], run: hit.row[9], size: hit.row[4] }).code}${hit.row[6] ? ` · ${Number(hit.row[6]).toFixed(2)} mm` : ''}`, ok: true } : null); return { ok }; }
    const row = [...(pieces?.seeds ?? []), ...(pieces?.blocks ?? [])].find((r) => used.has(r[0]) && is(r)); if (row) { setSaid({ t: `Already on the holder, place ${used.get(row[0])}.`, ok: false }); return { ok: true }; }
    const group = (no: string) => groups.find((g) => g.no === no || g.ret?.job_no === no) ?? groups.find((g) => { const i = peShown(no).info; return !!i?.run && !!i.machine && g.machine === i.machine && !!g.run && g.run.startsWith(i.run.slice(0, 5)); });
    const g = group(qq) ?? (/^PS\d+$/i.test(qq) ? groups.find((x) => x.no === qq.toUpperCase()) : undefined); if (g) { setSaid({ t: '', ok: true, g }); return { ok: true }; }
    setSaid({ t: `${named ?? qq}: looking…`, ok: false });
    void (async () => { const { data, error } = await supabase().rpc('scan_lookup', { p_code: qq }); const h = data as (ScanHit & { no?: string }) | null; if (error) return setSaid({ t: `${qq} is not a free piece on this phone. Asking the server needs internet.`, ok: false });
      if (!h || h.type === 'choose') return setSaid({ t: h ? `${qq} stands for several things. Scan a piece label.` : `${qq} is not known.`, ok: false }); const g2 = h.no ? group(h.no) : undefined; if (g2) return setSaid({ t: '', ok: true, g: g2 }); const who = h.no ? nm(h.no) : qq;
      if (h.type === 'seed' || h.type === 'block') { const { data: p } = await supabase().from(h.type === 'seed' ? 'seeds' : 'blocks').select('status').eq('id', h.id).maybeSingle(); const st = (p as { status?: string } | null)?.status;
        return setSaid({ t: `${who} is not free: ${h.laser_job_id ? 'at laser' : h.polish_job_id ? 'at polish' : st === 'available' ? 'it came in a moment ago, open this page again' : STATUS_WORD[st ?? ''] ?? st ?? 'not in stock'}.`, ok: false }); }
      setSaid({ t: `${who}: no free piece of it is in the lab.`, ok: false }); })(); return { ok: false }; };
  const pill = (on: boolean) => `press min-h-11 shrink-0 rounded-full px-3 text-sm font-semibold ${on ? 'ui-picked' : 'text-slate-800 ring-1 ring-inset ring-slate-300'}`;
  const props = { room, roomFor, target, add: put, one, fromReject, parents, holderEmpty }; const filtered = !!(q || load || polish || direct || type || mm || yellow);
  if (!pieces) return <p className="text-sm text-amber-800">Piece list not downloaded yet. Connect to internet once.</p>;
  const full = room <= 0 && !filtered && !scan;   // nothing to add: the list only pushes the holder down
  if (shut) return <div ref={root} className="scroll-mt-40"><button type="button" onClick={() => setFolded(false)} className="press min-h-12 w-full rounded-xl text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-300">+ Add / top up pieces</button></div>;
  return (
    <div ref={root} className="space-y-3 scroll-mt-40">
      <div className="flex gap-2"><input ref={box} className="h-12 min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3" type="search" enterKeyHint="search" value={q} onChange={(e) => { setQ(e.target.value); setMax(3); setSaid(null); }} onKeyDown={(e) => { if (e.key !== 'Enter' || !q.trim()) return; e.preventDefault(); if (!asked && !packetNo(q, byId) && single.length !== 1 && /^[\d.x× ]+$/i.test(q.trim())) return; if (onCode(normalizeScan(q), q).ok) setQ(''); }} placeholder="Search or scan: packet, run, size, ct" aria-label="Search pieces" />
        <button type="button" aria-pressed={scan} onClick={() => { setScan(!scan); setSaid(null); }} className={`press h-12 shrink-0 rounded-xl px-4 text-sm font-semibold ring-1 ring-inset ${scan ? 'ui-picked' : 'text-slate-800 ring-slate-300'}`}>{scan ? 'Done' : 'Scan'}</button></div>
      {scan && <Scanner onNoCamera={() => { setScan(false); setSaid({ t: 'Ready for the barcode gun. Pull the trigger on a piece or packet label.', ok: null }); box.current?.focus(); }} onCode={onCode} />}
      {said && (said.g ? <GroupCard g={said.g} open={false} setOpen={() => { setScan(false); setOpen(said.g!.key); setQ(''); }} {...props} /> : <p role="status" className={`rounded-xl px-3 py-2 text-sm font-medium ${said.ok === null ? 'bg-slate-500/10 text-slate-800' : said.ok ? 'bg-emerald-500/10 text-emerald-900' : 'bg-amber-500/10 text-amber-900'}`}>{said.t}</p>)}
      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1" role="group" aria-label="Filter pieces">
        <button type="button" aria-pressed={polish} onClick={() => { setPolish(!polish); setDirect(false); }} className={pill(polish)}>From polish</button>
        <button type="button" aria-pressed={load} onClick={() => { setLoad(!load); setDirect(false); }} className={pill(load)}>Loading Box{inLoad ? ` ${inLoad}` : ''}</button>
        {(['block', 'seed'] as const).map((k) => <button key={k} type="button" aria-pressed={type === k} onClick={() => setType(type === k ? null : k)} className={pill(type === k)}>{k === 'block' ? 'Blocks' : 'Seeds'}</button>)}
        {target != null && <button type="button" aria-pressed={near > 0} aria-label={mm ? `Height match ±${mm.toFixed(2)} mm` : 'Height match'} onClick={() => setNear((near + 1) % 3)} className={pill(near > 0)}>H ±{(mm ?? 0.1).toFixed(2)}</button>}
        {mixed && <button type="button" aria-pressed={yellow} onClick={() => setYellow(!yellow)} className={pill(yellow)}>Yellow</button>}
        {sizeFixed && seedSize > 0 && <button type="button" aria-pressed={!anySize} onClick={() => setAnySize(!anySize)} className={pill(!anySize)}>{seedSize}×{seedSize}</button>}
        {unpolished.length > 0 && <button type="button" aria-pressed={direct} onClick={() => { setDirect(!direct); setLoad(false); setMax(3); }} className={`press min-h-11 shrink-0 rounded-full px-3 text-sm ${direct ? 'ui-picked font-semibold' : 'font-medium text-slate-600 underline'}`}>Direct from cycle {unpolished.length}</button>}</div>
      {full ? <p className="rounded-xl bg-emerald-500/10 px-3 py-2.5 text-sm font-medium text-emerald-900">The holder is full. To change a piece, tap it on the holder and take it out.</p> : <>
      <p className="text-sm tabular-nums text-slate-600" aria-label="Pieces found"><b className="text-slate-900">{n}</b> free{mm != null && target != null ? ` · ${(target - mm).toFixed(2)}–${(target + mm).toFixed(2)} mm, like the holder` : ''}{!raw && (bad || !online) ? ' · returns from polish need internet' : ''}</p>
      <ul className="space-y-2" aria-label="Groups of pieces">{list.slice(0, single.length ? Math.min(max, 3) : max).map((g) => <li key={g.key}><GroupCard g={g} open={open === g.key} setOpen={() => setOpen(open === g.key ? null : g.key)} {...props} /></li>)}</ul>
      {!single.length && list.length <= max && max > 3 && list.length > 3 && <button type="button" onClick={() => setMax(3)} className="press min-h-11 w-full rounded-xl text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-300">Show less</button>}
      {!single.length && list.length > max && <button type="button" onClick={() => setMax(max + 12)} className="press min-h-11 w-full rounded-xl text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-300">Show more · {list.length - max} group{list.length - max === 1 ? '' : 's'}</button>}
      {single.length > 0 && <section aria-label="Single pieces"><h4 className="text-sm font-semibold">Single pieces{target != null ? ', closest in height first' : ''}</h4><ul className="mt-1 divide-y divide-slate-100">{single.map((x) => <Line key={x.row[0]} x={x} room={room} one={one} fromReject={fromReject} parents={parents} />)}</ul>{n > single.length && <p className="pt-1 text-xs text-slate-600">{single.length} of {n} shown. Type more to narrow it down.</p>}</section>}
      {!list.length && <Empty>{mm != null ? `No free piece within ±${mm.toFixed(2)} mm of the holder.` : filtered || size ? 'No free piece matches.' : 'No free piece in the lab.'}{near === 1 && <button type="button" className="mt-2 block min-h-11 w-full text-sm font-semibold text-slate-900 underline" onClick={() => setNear(2)}>Try ±0.20 mm</button>}{size ? <button type="button" className="mt-2 block min-h-11 w-full text-sm font-semibold text-slate-900 underline" onClick={() => setAnySize(true)}>Look in every size</button> : null}</Empty>}</>}
    </div>);
}

/** the batch and cycle all of these pieces left, when it is one */
function parentOf(p: Parents, rows: PieceRow[]) {
  const keys = new Set(rows.map((r) => p.pieces[r[0]]?.join(' ') ?? '')); const one = keys.size === 1 ? p.pieces[rows[0][0]] : undefined; return one && p.batches[one[0]] ? { ...p.batches[one[0]], cycle: one[1] } : null;
}

/** one free piece; the tap puts it on the holder */
function Line({ x, room, one, fromReject, parents }: { x: Pick; room: number; one: (x: Pick) => void; fromReject: (id: string) => boolean; parents: Parents }) {
  const from = parentOf(parents, [x.row]);
  const [id, no, , weight, l, w, h, origin, machine, run, colour] = x.row; const ct = ctNum([{ weight, lot: useLotOf()(id) }]); const code = peShown(no, { machine, run, size: l }).code;
  return (
    <li><button type="button" disabled={room <= 0} onClick={() => one(x)} aria-label={`Add ${code} ${no}`} className="press flex min-h-14 w-full items-center gap-3 py-1.5 text-left disabled:opacity-50">
      <span className={`w-12 shrink-0 text-lg font-bold tabular-nums ${oddHeight(h) ? 'text-sm text-amber-800' : ''}`}>{h != null ? Number(h).toFixed(2) : '—'}</span>
      <span className="min-w-0 flex-1"><PeCode no={no} hint={{ machine, run, size: l }} />{from && <span className="ml-1.5 text-xs font-semibold text-slate-700">C{from.cycle}</span>}<span className="block text-xs text-slate-600">{[`${ct} ct`, `${l ?? '—'} × ${w ?? '—'} mm`, /^white$/i.test(colour ?? '') ? null : colour?.toLowerCase()].filter(Boolean).join(' · ')}</span>
        {oddHeight(h) && <span className="block text-xs font-medium text-amber-800">Height to check</span>}{origin && <span className="block text-xs font-medium text-amber-800">Lab seed · {origin}</span>}{fromReject(id) && <span className="block text-xs font-semibold text-amber-800">{TRIAL_FROM_REJECT}</span>}</span>
      <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full ui-solid text-xl font-semibold leading-none">+</span></button></li>);
}

/** pieces that belong together: one tap puts them on the holder */
function GroupCard({ g, open, setOpen, room, roomFor, target, add, one, fromReject, parents, holderEmpty }: { parents: Parents; holderEmpty: boolean; g: StockGroup; open: boolean; setOpen: () => void; room: number; roomFor: (list: Pick[]) => number; target: number | null; add: (g: StockGroup, name: string) => void; one: (x: Pick) => void; fromReject: (id: string) => boolean }) {
  const rej = g.list.filter((x) => fromReject(x.row[0])).length;
  const n = g.list.length; const whole = !!g.batch && holderEmpty && n === g.batch.cells.length; const only = !!g.batch && joined(g.batch);
  const from = g.batch ? null : parentOf(parents, g.list.map((x) => x.row));
  // a packet whose pieces grew in one run is named by that run and cycle, its PKT no. small beside it (Run Name rule)
  const pk = usePeNames(g.kind === 'box' && g.no ? [g.no] : [])(g.no);
  const runs = new Set(g.list.map((x) => (x.row[8] && x.row[9] ? `${x.row[8]}|${x.row[9]}` : ''))); const [mc, rn] = runs.size === 1 ? [...runs][0].split('|') : [];
  const id = useBoxBoard()?.find((b) => b.box_no === g.no)?.id; const code = usePacketCodes(g.kind === 'box' && id ? [id] : [])[id ?? ''];
  const run = g.kind === 'box' && !from?.run && rn && /^[A-Z]{3}\d{2}/.test(rn) ? batchCode(mc, rn, { cycle: pk.info?.cycle ?? code?.cycle }) : null;
  const label = run ?? (from?.run ? batchCode(from.machine, from.run, { cycle: from.cycle }) : title(g));
  const { take, left } = whole ? { take: g.list, left: [] as Pick[] } : closest(g.list, roomFor(g.list), target); const far = target != null && g.mid != null && Math.abs(g.mid - target) > 0.4; const pending = !!g.ret?.pending; const [max, setMax] = useState(40);
  const lotOf = useLotOf(); const kept = useBoxOf()(g.list[0]?.row[0] ?? ''); const at = kept && kept !== g.no ? boxTitle(knownBox(kept)) : null;
  const sub = g.kind === 'polish' ? [`${ago(g.ret!.at)} from polish`, g.ret!.after_cycle && !/ C\d+$/.test(title(g)) ? `after cycle ${g.ret!.after_cycle}` : null, g.name, g.ret!.job_no] : g.kind === 'box' ? [g.name ?? 'packet', at] : g.kind === 'run' ? ['in stock'] : g.kind === 'lot' ? ['purchased'] : g.kind === 'live' ? [g.polished ? 'back from polish' : 'direct from cycle', only ? 'one chocolate: goes in whole' : null] : [];
  const named = from ? [from.run ? null : from.no, ...sub] : sub;
  return (
    <article className={`rounded-2xl p-3 ring-1 ring-inset ${isPolished(g) ? 'bg-emerald-500/[0.07] ring-emerald-600/25' : 'bg-slate-50 ring-slate-900/10'}`} aria-label={`Group ${g.kind === 'box' ? `${label} ${g.no}` : title(g)}`}>
      <div className="flex items-start justify-between gap-2"><p className="min-w-0 font-semibold">{g.batch ? <PeCode no={g.no} hint={batchHint(g.batch)} now />
          : run ? <>{run} <span className="text-xs font-normal text-slate-500">{g.no}</span></>
          : from?.no ? <><PeCode no={from.no} hint={{ kind: 'batch', machine: from.machine, run: from.run, cycle: from.cycle }} serial={false} />{g.kind === 'box' && <span className="ml-1.5 text-xs font-normal text-slate-500">{g.no}</span>}</>
          : (g.kind === 'polish' || g.kind === 'box') && g.no ? <PeCode no={g.no} hint={g.kind === 'polish' ? { kind: 'batch', machine: g.machine, run: g.run } : undefined} serial={false} /> : title(g)}<span className="block text-xs font-normal text-slate-600">{named.filter(Boolean).join(' · ')}</span></p>
        <p className="shrink-0 text-right"><b className="text-lg tabular-nums leading-none">{n}</b> <span className="text-xs text-slate-600">pcs</span></p></div>
      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm tabular-nums text-slate-800"><b>{spreadText(g.heights)}</b><span>{ctText(weigh(g.list.map((x) => ({ weight: x.row[3], lot: lotOf(x.row[0]) }))))}</span>
        {far ? <Pill tone="amber">{Math.abs(g.mid! - target!).toFixed(2)} mm {g.mid! > target! ? 'higher' : 'lower'} than the holder</Pill> : g.heights?.wide && <Pill tone="amber">{g.heights.gap.toFixed(2)} mm apart</Pill>}{g.odd > 0 && <Pill tone="amber">{g.odd} height{g.odd === 1 ? '' : 's'} to check</Pill>}{rej > 0 && <Pill tone="amber">{TRIAL_FROM_REJECT}</Pill>}</p>
      {pending ? <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">Not accepted in the lab yet. Accept it first (Today → To receive).</p>
        : <div className="mt-2 flex gap-2"><button type="button" disabled={!take.length || (only && (!whole))} onClick={() => add(g, label)} className={`press min-h-12 min-w-0 flex-1 rounded-xl px-3 font-semibold disabled:opacity-40 ${far ? 'bg-white text-slate-800 ring-1 ring-inset ring-slate-300' : 'ui-picked'}`}>{only && !whole ? 'Goes in alone' : room <= 0 && !whole ? 'Holder is full' : !take.length ? 'Add one by one' : left.length ? `Add ${take.length} closest` : n === 1 ? 'Add it' : `Add all ${n}`}</button>
          {!only && <button type="button" onClick={setOpen} aria-expanded={open} className="press min-h-12 shrink-0 rounded-xl bg-white px-4 text-sm font-semibold text-slate-800 ring-1 ring-inset ring-slate-300">{open ? 'Close' : 'Pieces'}</button>}</div>}
      {open && !pending && <ul className="mt-2 divide-y divide-slate-100 rounded-xl bg-white px-3 ring-1 ring-inset ring-slate-200">{g.list.slice(0, max).map((x) => <Line key={x.row[0]} x={x} room={room} one={one} fromReject={fromReject} parents={parents} />)}{n > max && <li><button type="button" onClick={() => setMax(max + 60)} className="min-h-11 w-full text-sm font-semibold text-slate-900 underline">Show {Math.min(60, n - max)} more</button></li>}</ul>}
    </article>);
}
