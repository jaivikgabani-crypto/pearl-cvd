'use client';
// Storage boxes (owner 09-12-2026): chocolates are organised in boxes / holders (waiting for the laser, final chocolates, …). Each box has
// a number (BOX-1 …) and a label to stick on it; scanning that label opens the box and lists what is inside. Chocolates go
// in by scanning their labels (or typing C1004); a chocolate leaves its box by itself when it is issued to the laser.
// Packets (owner 15-12-2026): a plastic packet holding the blocks separated from one chocolate (PKT-1 …) is a box with purpose
// 'packet': only blocks go in it, its label lists nothing but scanning it shows every block with weight and height.
// Drawn by /boxes (?box=<id> or ?no=BOX-3, only who may open the boxes) and /packet (?id=<id> or ?no=PKT-2, everyone: owner 27-12-2026).
// &print=label | list prints the label (62 × 28.9 mm) or the contents sheet (A4). A lot goes into a vault box (0180, lib/boxRole.ts) with an Admin's PIN.
import { type HeldFact, lotRun, reasonLine } from '@/lib/holdCustody';
import { useReload } from '@/lib/answer';
import { type PeHint, peShown, usePeNames } from '@/lib/peNames';
import type { HoldTag } from '@/lib/hold';
import { PeCode } from '@/components/PeCode';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import Qr from '@/components/Qr';
import { useAdminPin } from '@/components/AdminPin';
import BoxMark, { BoxPick } from '@/components/boxes/BoxMark';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { useKept } from '@/lib/keep';
import { usePinGate } from '@/components/SignOff';
import { Button, Empty, List, Page, Row, Tabs } from '@/components/ui';
import { kvSaveSoon, memGet, memLoad, memSet } from '@/lib/db';
import { act } from '@/lib/floor';
import { useLaser } from '@/lib/laser';
import { usePolish } from '@/lib/polish';
import { awayMap, inVault, outOf, outText, partsOf, repeatsTitle } from '@/lib/boxAway';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { halfOf } from '@/lib/scanResolve';
import { fromShortCode, normalizeScan, parseLabel } from '@/lib/shortcode';
import { supabase } from '@/lib/supabase';
import { printDoc } from '@/lib/print';
import { boxTitle, byRole, mayHold, piecesOnly, rememberBoxes, ROLE_COLOR, ROLE_RULE } from '@/lib/boxRole';
import TakeOutAsk from '@/components/boxes/TakeOutAsk';
import SendBox, { BoxSends } from '@/components/boxes/SendBox';
import NoBoxBanner from '@/components/boxes/NoBoxBanner';
import { lastCheckText } from '@/lib/boxLedger';
import { isOwner, mayAct, mayBoxes, stationOf } from '@/lib/desk';
import { type PlaceLot, placeLots } from '@/lib/placeBox';
import { ctNum, ctText, weigh, type Weighed } from '@/lib/facts';
import { useBoxWaiting, waitingIds } from '@/lib/boxWaiting';
import { type PacketInfo, packetTitle, usePacketCodes } from '@/lib/packets';
import { LABEL_MM, LabelPaper, LOT_PRINT_CSS, LotLabel, StoreBoxLabel } from '@/components/labels/LotLabel';
import { packetLot, runTight, runWords } from '@/lib/lotLabel';
import { looseStock, runOfRans, useRans } from '@/lib/runNames';
import BoxContents from '@/components/boxes/BoxContents';
import FindInBoxes from '@/components/boxes/FindInBoxes';
import BoxWaiting, { ConfirmBox } from '@/components/boxes/BoxWaiting';
import PacketPieces from '@/components/boxes/PacketPieces';
import ScanChoice, { type ScanReply } from '@/components/ScanChoice';
import { batchFacts, type BatchLot, batchLots, findBatch, isBatchNo } from '@/lib/batchLots';
import { type Box, boxLots, boxTotals, inPkt, isPkt, type Item, loosePackets, packetsOf, peQuery, pieceWord, type Purpose, splitCodes, tagOf, totalsText, words } from '@/lib/boxView';
import { type PeInfo } from '@/lib/peCode';
import { loadPeNames } from '@/lib/peNames';
import { type ManifestRow, useManifest } from '@/lib/manifest';
import { boxBoard } from '@/lib/boxBoard';

// loaded on the tab only
const BoxLedger = dynamic(() => import('@/components/boxes/BoxLedger'), { ssr: false });
// only Admin and Owner ever load it
const PhysicalCheck = dynamic(() => import('@/components/boxes/PhysicalCheck'), { ssr: false });

type Found = { id: string; no: string; code: string | null; weight: number | null; height: number | null; status: string; in_lab: boolean; box_no: string | null; run: string | null; seed?: boolean; hold?: HoldTag | null; length?: number | null; width?: number | null };
// box rules (owner 09-12-2026): what may go in a box
const PURPOSE: Record<Purpose, { label: string; rule: string }> = {
  laser: { label: 'Hold for laser', rule: 'Only chocolates waiting for their laser job: cycle ended (intermediate) and final chocolates waiting for seed removal' },
  final: { label: 'Final chocolates', rule: 'Only final chocolates' },
  any: { label: 'Anything', rule: 'Any chocolate in stock' },
  packet: { label: 'Packet of pieces', rule: 'A plastic packet holding the blocks separated from a chocolate' } };
const BOX_KINDS: Purpose[] = ['laser', 'final', 'any'];
const ruleOf = (b: Box | null) => (b?.role ? { label: boxTitle(b), rule: ROLE_RULE[b.role] } : PURPOSE[b?.purpose ?? 'any']);
/** scanned / typed blocks, chocolates (C1073: its separated blocks), batches (P1091), seeds (S20140), or any Pearl Exim code (B · PE04-DEC01 · 07) → the blocks and seeds */
const findBlocks = async (raw: string, boxes: Box[]) => {
  const typed = /^PEARL/i.test(raw.trim()) ? [normalizeScan(raw), parseLabel(raw)?.no ?? ''].filter(Boolean) : splitCodes(raw); const missing: string[] = [];
  // packet_find knows only the old numbers: a Pearl Exim code is looked up first (pe_lookup, 0158); a packet's code stands for the pieces in it
  const nos = await Promise.all(typed.map(async (c) => {
    const q = peQuery(c); if (!q) return [/^C\d+$/i.test(c) ? fromShortCode(c) : c];
    const { data, error } = await supabase().rpc('pe_lookup', { p_q: q }); if (error) return null;
    const got = ((data ?? []) as PeInfo[]).flatMap((i) => (i.kind === 'packet' ? boxes.filter((b) => b.box_no === i.no).flatMap(inPkt).map((x) => x.no) : [i.no])); if (!got.length) missing.push(c); return got; }));
  if (nos.some((x) => !x)) return null;
  const { data, error } = await supabase().rpc('packet_find', { p_codes: [...new Set(nos.flat() as string[])] });
  if (error) return null;
  const r = data as { blocks: Found[]; seeds?: Found[]; missing: string[] }; const no = [...missing, ...r.missing];
  return { blocks: [...r.blocks, ...(r.seeds ?? []).map((x) => ({ ...x, seed: true }))], missing: no.length ? `Not found: ${no.map((c) => peShown(c).code).join(', ')}` : '' };
};
const foundHint = (f: Found): PeHint => ({ run: f.run, size: f.length });
const foundName = (f: Found) => peShown(f.no, foundHint(f)).code;
const foundItem = (f: Found): Item => ({ id: f.id, type: f.seed ? 'seed' : 'block', no: f.no, code: f.code, weight: f.weight, pcs: 1, height: f.height, color: null, run: f.run, machine: null, ended: null, length: f.length, width: f.width, hold: f.hold });
const idsOf = (fs: Found[]) => ({ block_ids: fs.filter((f) => !f.seed).map((f) => f.id), seed_ids: fs.filter((f) => f.seed).map((f) => f.id) });
/** the pieces out of every packet and box, on this phone's copy */
const without = (b: Box, ids: Set<string>): Box => ({ ...b, items: b.items.filter((i) => !ids.has(i.id)), seeds: b.seeds?.filter((i) => !ids.has(i.id)) });
const withIn = (b: Box, fs: Found[]): Box => ({ ...b, items: [...b.items, ...fs.filter((f) => !f.seed).map(foundItem)], seeds: [...(b.seeds ?? []), ...fs.filter((f) => f.seed).map(foundItem)] });
const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';
// organised by machine number (owner 09-12-2026): PE01, PE02 … then the chocolate number
const byMachine = (a: Item, b: Item) => (a.machine ?? '~').localeCompare(b.machine ?? '~', undefined, { numeric: true }) || a.no.localeCompare(b.no, undefined, { numeric: true });
/** a box as plain text on paper: its name, then BOX-n */
const title = (b: Box) => (isPkt(b) ? `${b.box_no}${b.name ? ` · ${b.name}` : ''}` : boxTitle(b) === b.box_no ? b.box_no : `${boxTitle(b)} · ${b.box_no}`);

function useBoxes() {
  const [boxes, setBoxes] = useState<Box[] | null>(() => memGet<Box[]>('boxes') ?? null); const [err, setErr] = useState('');
  const load = useCallback(async () => {
    const c = await memLoad<Box[]>('boxes'); if (c) setBoxes(c);
    if (!navigator.onLine) { if (!c) setErr('Needs internet the first time.'); return; }
    const { data, error } = await boxBoard();
    if (error) { if (!c) setErr(/NOT_ALLOWED/.test(error.message) ? 'Could not load boxes: switch person once with internet.' : 'Could not load. Try again.'); return; }
    memSet('boxes', data); setBoxes(data as Box[]); setErr(''); kvSaveSoon({ boxes: data });
  }, []);
  useEffect(() => { void load(); }, [load]);
  // saved from the "To put in box" list (a new packet, a lot in its box): the boxes are read again
  useEffect(() => { const f = () => void load(); window.addEventListener('pearl-saved', f); return () => window.removeEventListener('pearl-saved', f); }, [load]);
  const local = useCallback((f: (b: Box[]) => Box[]) => { const next = f(memGet<Box[]>('boxes') ?? []); memSet('boxes', next); setBoxes(next); setTimeout(() => void load(), 4000); setTimeout(() => void load(), 12000); }, [load]);
  useMemo(() => rememberBoxes(boxes), [boxes]);
  return { boxes, err, local };
}

/** a packet by its code; a storage box by its name */
const boxName = (b: Box) => (isPkt(b) ? peShown(b.box_no).code : boxTitle(b));
/** the label stuck on a packet or a storage box (owner 26-12-2026: both on the 62 × 28.9 mm roll): scan it to see what is inside */
function BoxLabel({ b, code, chocolate }: { b: Box; code: string; /** the chocolate its pieces were cut from */ chocolate: string | null }) {
  // the QR is the number alone (owner 27-12-2026): few, large modules. Labels with the long PEARLBOX|id|PKT-43 keep working
  if (!isPkt(b)) return <StoreBoxLabel no={b.box_no} title={boxTitle(b)} place={b.location} />;
  return <PacketLabel b={b} qr={b.box_no} code={code} chocolate={chocolate} />;
}
export function PacketLabel({ b, qr, code: known, chocolate, held }: { b: Box; qr: string; code: string; chocolate: string | null; /** already on the screen (0204) */ held?: HeldFact[] }) {
  // held pieces in it (0204): the label says what they were held after and why, wherever it is printed
  const asked = useReload<HeldFact[]>(held || !b.id ? null : `hold_tags:${b.id}`, () => supabase().rpc('hold_packet_tags', { p_box: b.id }));
  const facts = held ?? asked.data ?? []; const ran = lotRun(facts); const reason = reasonLine(facts.map((f) => f.why));
  // run and cycle from the pieces themselves (31-12-2026): the server names a packet by its chocolates, so one of batch pieces had none
  const all = inPkt(b); const ranFor = useRans(all.map((i) => i.no)); const of = ran ? null : runOfRans(all.map(ranFor));
  const l = packetLot(b, chocolate); const run = ran ?? of ?? (known !== b.box_no ? runWords(known) : looseStock(b.box_no)); const mixed = run.startsWith('Mixed');
  return <LotLabel kind={l.kind} qr={qr} caption={l.held && (ran || of) && !mixed ? runTight(run) : ran || mixed || known === b.box_no ? b.box_no : runTight(known)} run={run} own={run.includes(b.box_no) ? null : b.box_no} stats={l.stats} spec={l.spec} lead={l.lead} remark={b.note} reason={reason} />;
}

/** A4 sheet of what is in the box, to keep with it */
/** one row of a box's contents list (owner 20-12-2026): chocolates AND the packets kept in the box, numbered 1…N in one table */
type SheetRow = { key: string; kind: 'CH' | 'PK'; code: string; machine: string | null; run: string | null; pcs: number; w: Weighed[]; h: number | null; color: string | null };
const tagged = (kind: 'CH' | 'PK', c: string) => (/^(CH|PK)\s*·/.test(c) ? c : `${kind} · ${c}`);
/** chocolates + packets in the box's stock-list order (0135 box_manifest Sr No., e.g. BOX-1), the rest after it by machine. The run falls
 *  back to the stock list's lot: old Kodllin chocolates (e.g. CH_476 · PE24) have no run on their cycle, so the column printed blank. */
function sheetRows(b: Box, packets: Box[], manifest: ManifestRow[] | null, info: Record<string, PacketInfo>): SheetRow[] {
  const chRow = (i: Item, m?: ManifestRow): SheetRow => ({ key: i.id, kind: 'CH', code: tagged('CH', m?.code ?? peShown(i.no, i).code), machine: i.machine ?? m?.machine ?? null, run: i.run ?? m?.lot ?? null,
    pcs: i.pcs ?? m?.pcs ?? 0, w: [i], h: i.height != null ? Number(i.height) : null, color: i.color && i.color !== 'WHITE' ? i.color : null });
  const pkRow = (p: Box, m?: ManifestRow): SheetRow => { const its = inPkt(p); const hs = its.map((x) => Number(x.height)).filter((x) => x > 0); const pi = info[p.id];
    const code = m?.code ?? packetTitle(pi, p.box_no);
    return { key: p.id, kind: 'PK', code: tagged('PK', /^PKT-/i.test(code) && p.name ? p.name : code), machine: pi?.machine ?? m?.machine ?? null, run: pi?.run ?? m?.lot ?? null,
      pcs: its.length, w: its, h: hs.length ? Math.round((hs.reduce((a, x) => a + x, 0) / hs.length) * 100) / 100 : null, color: null }; };
  const out: SheetRow[] = []; const seen = new Set<string>();
  for (const m of manifest ?? []) {
    if (m.kind === 'chocolate') { const i = b.items.find((x) => x.id === m.chocolate_id); if (i && !seen.has(i.id)) { out.push(chRow(i, m)); seen.add(i.id); } }
    else { const p = packets.find((x) => x.id === m.packet_id); if (p && !seen.has(p.id)) { out.push(pkRow(p, m)); seen.add(p.id); } }
  }
  [...b.items].sort(byMachine).filter((i) => !seen.has(i.id)).forEach((i) => out.push(chRow(i)));
  packets.filter((p) => !seen.has(p.id)).sort((x, y) => (info[x.id]?.machine ?? '~').localeCompare(info[y.id]?.machine ?? '~', undefined, { numeric: true })).forEach((p) => out.push(pkRow(p)));
  return out;
}

function ContentsSheet({ b, packets = [], manifest = null, info = {} }: { b: Box; packets?: Box[]; manifest?: ManifestRow[] | null; info?: Record<string, PacketInfo> }) {
  const rows = isPkt(b) ? [] : sheetRows(b, packets, manifest, info);
  const nCh = rows.filter((r) => r.kind === 'CH').length, nPk = rows.length - nCh;
  const allPcs = rows.reduce((t, r) => t + r.pcs, 0), allCt = ctText(weigh(rows.flatMap((r) => r.w)));
  return (
    <div className="sheet mx-auto max-w-[190mm] bg-white p-4 text-[10pt] text-black">
      <div className="mb-3 flex items-center gap-3 border-b border-black pb-2">
        <Qr value={b.box_no} mm={22} className="shrink-0" />
        <div className="flex-1"><div className="text-[16pt] font-black">{title(b)}</div>
          <div>{isPkt(b) ? `${tagOf(b) ? `${tagOf(b)} · ` : ''}${pieceWord(b)} · ${ctText(weigh(inPkt(b)))}` : `${rows.length} items (${nCh} CH + ${nPk} PK) · ${allPcs.toLocaleString('en-IN')} pcs · ${allCt}`}{b.location ? ` · ${b.location}` : ''}</div>
          <div className="text-[8pt]">Printed {new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })} · scan the code for the latest list</div></div>
        <img src="/logo-mark.svg" alt="" width={653} height={847} className="h-[14mm] w-auto" />
      </div>
      {isPkt(b) ? <table className="w-full border-collapse text-left">
        <thead><tr className="border-b border-black">{['#', 'Piece', 'Batch', 'Weight ct', 'H mm'].map((h) => <th key={h} className="py-1 pr-2">{h}</th>)}</tr></thead>
        <tbody>{inPkt(b).map((i, k) => (
          <tr key={i.id} className="border-b border-slate-300">
            <td className="py-1 pr-2">{k + 1}</td><td className="py-1 pr-2 font-bold"><PeCode no={i.no} hint={{ machine: i.machine, run: i.run }} /></td><td className="pr-2">{i.run ?? ''}</td>
            <td className="pr-2">{ctNum([i])}</td><td>{i.height != null ? Number(i.height).toFixed(2) : ''}</td></tr>))}
          <tr className="border-t-2 border-black font-bold"><td className="py-1" colSpan={3}>Total {pieceWord(b)}</td><td>{ctText(weigh(inPkt(b)))}</td><td /></tr></tbody>
      </table> : <table className="w-full border-collapse text-left">
        <thead><tr className="border-b border-black">{['#', 'Chocolate / packet', 'Machine', 'Run', 'Pcs', 'Weight ct', 'H mm', 'Colour'].map((h) => <th key={h} className="py-1 pr-2">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, k) => (
          <tr key={r.key} className="border-b border-slate-300">
            <td className="py-1 pr-2">{k + 1}</td><td className="py-1 pr-2 font-bold">{r.code}</td><td className="pr-2">{r.machine ?? ''}</td><td className="pr-2">{r.run ?? ''}</td>
            <td className="pr-2">{r.pcs || ''}</td><td className="pr-2">{ctNum(r.w)}</td><td className="pr-2">{r.h != null ? r.h.toFixed(2) : ''}</td>
            <td>{r.color ?? ''}</td></tr>))}
          <tr className="border-t-2 border-black font-bold"><td className="py-1" colSpan={4}>Total {rows.length} items ({nCh} CH + {nPk} PK)</td><td>{allPcs.toLocaleString('en-IN')}</td>
            <td>{allCt}</td><td colSpan={2} /></tr></tbody>
      </table>}
    </div>);
}

export default function Vault({ packet: page }: { /** the page of one packet, open to everyone */ packet?: boolean }) {
  const sp = useSearchParams(); const router = useRouter();
  const { person, can, boot } = useSession(); const { laser } = useLaser(); const { gate, pinEl: ownPin } = usePinGate(); const { may: admin, askAdmin, adminEl } = useAdminPin();
  const [why, setWhy] = useState<{ title: string; run: (reason: string) => void } | null>(null); const [tab, setTab] = useState<'stock' | 'ledger'>('stock');
  const pinEl = <>{ownPin}{why && <TakeOutAsk title={why.title} close={() => setWhy(null)} onOk={(reason) => { setWhy(null); why.run(reason); }} />}{adminEl}</>;
  const { boxes, err, local } = useBoxes(); const { board: polish } = usePolish(); const away = useMemo(() => awayMap(laser, polish), [laser, polish]);
  // what stands on the shelf: pieces at the laser or at polish are in no box, whatever box their packet belongs to
  const vaultBoxes = useMemo(() => inVault(boxes ?? [], away), [boxes, away]); const notIn = waitingIds(useBoxWaiting().data);
  const [adding, setAdding] = useState<string[]>([]); const [scan, setScan] = useState(''); const [msg, setMsg] = useState('');
  const [newBox, setNewBox] = useState<{ name: string; location: string; purpose: Purpose; auto: boolean } | null>(null);
  const [rules, setRules] = useState<{ name: string; purpose: Purpose; auto: boolean } | null>(null);
  const [blk, setBlk] = useState<Found[]>([]); const [busy, setBusy] = useState(false);
  const [newPkt, setNewPkt] = useState<{ code: string; name: string; location: string; found: Found[] | null; msg: string } | null>(null);
  const [to, setTo] = useState<string | null>(null);
  // a batch or packet label scanned into a box: what was said, what to choose from, the packets waiting for the PIN
  const [said, setSaid] = useState(''); const [choose, setChoose] = useState<ScanReply | null>(null); const [pkIn, setPkIn] = useState<string[]>([]);
  const boxParam = sp.get('box') ?? sp.get('id'); const noParam = (sp.get('no') ?? '').toUpperCase().replace(/^BOX[^0-9]?/, 'BOX-').replace(/^PKT[^0-9]?/, 'PKT-'); const print = sp.get('print'); const checking = sp.get('check') === '1';
  const named = boxes?.find((b) => b.id === boxParam || (noParam && b.box_no === noParam)) ?? null;
  // the short QR of an issued half (PKT-59-A) that is no packet of its own opens the packet it was split from, and says so
  const box = named ?? boxes?.find((b) => !!halfOf(noParam) && b.box_no === halfOf(noParam)) ?? null;
  // the box's physical stock list (0135, owner 20-12-2026): print all its labels in Sr No. order
  const manifest = useManifest(box && box.purpose !== 'packet' ? box.id : null);
  // owner 20-12-2026: the owner only looks here (no new box / packet, no edits)
  const edit = can('stock.boxes') && !isOwner(person, boot) && !stationOf(person, boot);   // 0149: its own right; seeing stock is not changing boxes (viewer)
  const vault = mayBoxes(person, boot); const store = (boxes ?? []).filter((b) => !isPkt(b)).sort(byRole);
  // one address per thing: a packet is /packet, a box is /boxes
  const wrong = !!box && isPkt(box) !== !!page && (!page || vault); const home = (b: Box, more = '') => `${isPkt(b) ? '/packet?id=' : '/boxes?box='}${b.id}${more}`;
  const moved = wrong ? home(box!, print ? `&print=${print}${sp.get('pdf') ? '&pdf=1' : ''}` : '') : null;
  useEffect(() => { if (moved) router.replace(moved); }, [moved, router]);
  const numberOf = (id: string) => boxes?.find((b) => b.id === id)?.box_no;
  const where = useMemo(() => new Map((boxes ?? []).flatMap((b) => b.items.map((i) => [i.id, b] as const))), [boxes]);
  // self-decoding packet codes PK · PE04-MAY01 · C1-B (0134 packet_codes); the PKT no. stays as the small serial
  const codes = usePacketCodes((boxes ?? []).filter(isPkt).map((b) => b.id));
  const pname = usePeNames((boxes ?? []).filter(isPkt).map((b) => b.box_no));
  // always run + cycle first: an emptied packet takes them from the parts it was split into, else from the name typed on it
  const pktTitle = (b: Box) => {
    if (codes[b.id]?.machine || codes[b.id]?.run) return packetTitle(codes[b.id], b.box_no);
    const own = pname(b.box_no).code; if (own !== b.box_no || inPkt(b).length) return own;
    const part = partsOf(boxes ?? [], b).map((x) => codes[x.id]).find((c) => c?.machine || c?.run);
    return part ? packetTitle({ ...part, name: b.name, letter: null, split_seq: 0 }, b.box_no) : b.name || own;
  };
  const [pq, setPq] = useKept('boxes.pq', '');
  useEffect(() => { setAdding([]); setBlk([]); setMsg(''); setRules(null); setTo(null); setTab('stock'); setWhy(null); setSaid(''); setChoose(null); setPkIn([]); }, [box?.id]);
  if (moved) return null;
  if (page && !(box && isPkt(box))) return <Page back title={box ? 'Boxes' : 'Packet'}>
    {box ? <Empty>Only an Admin or a Shift Incharge opens the boxes.</Empty> : boxes ? <Empty>{noParam || 'This packet'} was not found. It may be new: try again with internet.</Empty> : <p className="text-sm text-slate-600">{err || 'Loading…'}</p>}</Page>;

  if (print && box) return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-6 pt-4">
      <style>{print === 'label' ? LOT_PRINT_CSS : `@media print { header, nav, .no-print { display: none !important } html, body { margin: 0 !important; padding: 0 !important; background: #fff !important }
        .min-h-dvh { min-height: 0 !important } main { padding: 0 !important; margin: 0 !important }
        @page { size: A4; margin: 10mm } }`}</style>
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-bold">{isPkt(box) ? 'Packet' : 'Box'} {print === 'label' ? 'label' : 'contents'} · {isPkt(box) ? pktTitle(box) : boxName(box)}</h1>
        <Button kind="ghost" onClick={() => router.replace(home(box))}>Back</Button>
        <button onClick={() => void printDoc(print === 'label' ? { name: `${isPkt(box) ? 'Packet' : 'Box'} label ${box.box_no}`, w: LABEL_MM.w, h: LABEL_MM.h, pages: '.label' } : { name: `${isPkt(box) ? 'Packet' : 'Box'} ${box.box_no}`, w: 210, h: 297, margin: 10 })} className="h-12 rounded-xl btn-liquid px-5 font-semibold">Print</button>
      </div>
      {print === 'label' && <p className="no-print mb-3 text-xs text-slate-500">Print dialog: paper 62 × 28.9 mm · margins None · scale 100%</p>}
      {print === 'label' ? <LabelPaper><BoxLabel b={box} code={isPkt(box) ? pktTitle(box) : box.box_no} chocolate={codes[box.id]?.chocolate ?? null} /></LabelPaper> : <ContentsSheet b={vaultBoxes.find((x) => x.id === box.id) ?? box} packets={vaultBoxes.filter((x) => x.in_box_id === box.id)} manifest={manifest} info={codes} />}
      {print === 'label' && isPkt(box) && <div className="mt-4"><ConfirmBox match={(l) => l.packet_id === box.id} /></div>}
    </main>);

  // a scanned / typed chocolate (label QR, barcode, C1004 or CH_1004) → its id among the chocolates in stock
  const find = (raw: string) => {
    const v = fromShortCode(normalizeScan(raw)).toUpperCase(); const no = parseLabel(raw)?.no?.toUpperCase();
    return laser?.chocolates.find((c) => c[0] === v.toLowerCase() || c[1] === v || c[2] === v || (c[9] ?? '').toUpperCase() === v || (!!no && c[1] === no));
  };
  /** a batch label (P1038) or a packet's own label scanned into this box (29-12-2026): the chocolate or packet it stands for, taken when there is one,
   *  asked when there are several. false = no such label: the old reading goes on */
  const scanLots = async (raw: string): Promise<boolean> => {
    const code = normalizeScan(raw).toUpperCase(); if (!box || isPkt(box)) return false;
    const pkt = (boxes ?? []).find((b) => isPkt(b) && b.box_no.toUpperCase() === code); if (!pkt && !isBatchNo(code)) return false;
    let all: BatchLot[]; let unpacked = false;   // pieces of the batch that are in no packet
    if (pkt) all = [{ key: `packet:${pkt.id}`, type: 'packet', id: pkt.id, no: pkt.box_no, boxId: pkt.in_box_id ?? null, onBoard: true, items: inPkt(pkt), others: 0 }];
    else {
      const m = await findBatch(code); if (m === null) { setMsg(`${code}: could not look it up. Check the internet and scan it again.`); return true; }
      if (m === 'none') return false;
      all = batchLots(m, boxes ?? []).filter((l) => l.type === 'packet' || (l.type === 'chocolate' && !piecesOnly(box)));
      unpacked = m.pieces.size > all.reduce((n, l) => n + (l.type === 'packet' ? l.items.length : 0), 0);
      if (!all.length) { if (piecesOnly(box)) return false; setMsg(`${code}: no chocolate or packet of this batch is in a box or in stock.`); return true; }
    }
    await loadPeNames(all.map((l) => l.no));
    const name = (l: BatchLot) => { const p = l.type === 'packet' ? boxes?.find((b) => b.id === l.id) : null; const c = p ? pktTitle(p) : peShown(l.no, l.items[0] && { machine: l.items[0].machine, run: l.items[0].run }).code; return c === l.no ? c : `${c} (${l.no})`; };
    const inHere = (l: BatchLot) => l.boxId === box.id || (l.type === 'chocolate' && box.items.some((i) => i.id === l.id));
    const why = (l: BatchLot) => (l.type === 'packet' ? (!(edit && admin) ? 'an Admin moves a packet' : !mayHold(box, { states: l.items.map((i) => i.state) }) ? 'does not fit this box' : null)
      : !chocOf(l.id) ? 'not in stock (or already issued)' : box.purpose === 'laser' && chocOf(l.id)![13] === false ? 'laser job already done' : box.purpose === 'final' && !chocOf(l.id)![7] ? 'not final' : null);
    const can = all.filter((l) => !inHere(l) && !why(l));
    const take = (l: BatchLot): ScanReply => {
      if (l.type === 'packet') setPkIn((a) => (a.includes(l.id) ? a : [...a, l.id])); else setAdding((a) => (a.includes(l.id) ? a : [...a, l.id]));
      const text = `${isBatchNo(code) ? `${code} → ` : ''}${name(l)} is in the list below.`; setSaid(text); setChoose(null); return { ok: true, text };
    };
    if (!can.length && piecesOnly(box) && unpacked) return false;   // no packet to move: its loose pieces are read as before
    if (!can.length) setMsg(`${code}: ${all.map((l) => `${name(l)} ${inHere(l) ? `is already in ${boxTitle(box)}` : why(l)}`).join(', ')}.`);
    else if (can.length === 1) take(can[0]);
    else setChoose({ ok: false, text: `${code} is on ${can.length} lots. Which one is in your hand?`, choose: can.map((l) => ({ key: l.key, no: l.no,
      facts: [l.no, batchFacts(l, codes[l.id]?.cycle ?? peShown(l.no).info?.cycle), l.boxId ? `now in ${numberOf(l.boxId)}` : 'in no box'].filter(Boolean).join(' · '), pick: () => take(l) })) });
    return true;
  };
  const addCodes = async (raw: string) => {
    setMsg(''); setSaid(''); setChoose(null);
    const one = normalizeScan(raw).toUpperCase(); const label = isBatchNo(one) || /^PKT-/.test(one);
    if (label) setScan('');   // cleared at once: the next label of the gun is not lost while this one is looked up
    const parts = label ? [one] : /^PEARL/i.test(raw.trim()) ? [raw.trim()] : raw.split(/[\s,]+/).filter(Boolean); const miss: string[] = []; const ids: string[] = [];
    const misfit: string[] = [];
    for (const p of parts) { if (await scanLots(p)) continue; if (piecesOnly(box)) continue;   // Rejection, OK, Loading: never a whole chocolate
      const c = find(p); if (!c) { miss.push(p); continue; }
      const why = box?.purpose === 'laser' && c[13] === false ? 'laser job already done' : box?.purpose === 'final' && !c[7] ? 'not final' : null;
      if (why) misfit.push(`${peShown(c[1], { machine: c[11], run: c[14] }).code} (${why})`); else ids.push(c[0]); }
    setAdding((a) => [...a, ...ids.filter((id) => !a.includes(id) && !box?.items.some((i) => i.id === id))]);
    const bad = [miss.length && `Not in stock (or already issued): ${miss.join(', ')}`, misfit.length && `Does not fit this box: ${misfit.join(', ')}`].filter(Boolean).join(' · '); if (bad) setMsg(bad); if (!label) setScan('');
  };
  const chocOf = (id: string) => laser?.chocolates.find((c) => c[0] === id);
  const itemOf = (id: string): Item => { const c = chocOf(id); return { id, no: c?.[1] ?? id, code: c?.[9] ?? null, weight: c?.[3] ?? null, pcs: null, height: c?.[6] ?? null, color: null, run: null, machine: c?.[11] ?? null, ended: c?.[10] ?? null }; };

  /** into a vault box = an Admin's PIN; any other box or packet = the signed-in person's */
  const signIn = (what: string, run: (by: { signed_by?: string }) => Promise<void>) => (box?.role ? askAdmin(what, (id) => run({ signed_by: id })) : gate(what, () => run({})));
  const save = () => box && !piecesOnly(box) && person && adding.length && signIn(`Put ${adding.length} chocolate${adding.length === 1 ? '' : 's'} in ${boxTitle(box)}`, async (by) => {
    await act('box.put', { box_id: box.id, chocolate_ids: adding, ...by }, person.id);
    const moved = new Set(adding);
    local((bs) => bs.map((b) => (b.id === box.id ? { ...b, items: [...b.items, ...adding.map((id) => b.items.find((i) => i.id === id) ?? where.get(id)?.items.find((i) => i.id === id) ?? itemOf(id))] }
      : { ...b, items: b.items.filter((i) => !moved.has(i.id)) })));
    setAdding([]);
  });
  /** out of a box into no box (0190): the reason first, then an Admin's PIN */
  const takeOut = (title: string, run: (by: { reason: string; signed_by: string }) => Promise<void>) => setWhy({ title, run: (reason) => askAdmin(title, (id) => run({ reason, signed_by: id })) });
  const take = (i: Item, done?: () => void) => box && person && takeOut(`Take ${peShown(i.no, i).code} out of ${boxTitle(box)}`, async (by) => {
    await act('box.take', { chocolate_ids: [i.id], ...by }, person.id);
    local((bs) => bs.map((b) => (b.id === box.id ? { ...b, items: b.items.filter((x) => x.id !== i.id) } : b)));
    done?.();
  });
  const create = () => newBox && person && gate('New box', async () => {
    const id = uuid(); await act('box.create', { box_id: id, name: newBox.name.trim() || null, location_id: newBox.location || null, purpose: newBox.purpose, auto_fill: newBox.auto }, person.id);
    local((bs) => [...bs, { id, box_no: 'BOX (no. on sync)', name: newBox.name.trim() || null, location: laser?.locations.find((l) => l.id === newBox.location)?.name ?? null, note: null, purpose: newBox.purpose, auto_fill: newBox.auto, items: [] }]);
    setNewBox(null); router.replace(`/boxes?box=${id}`);
  });

  const saveRules = () => box && rules && person && gate(`Box rules · ${boxTitle(box)}`, async () => {
    await act('box.edit', { box_id: box.id, name: rules.name.trim() || null, purpose: rules.purpose, auto_fill: rules.auto }, person.id);
    local((bs) => bs.map((b) => (b.id === box.id ? { ...b, name: rules.name.trim() || null, purpose: rules.purpose, auto_fill: rules.auto } : b))); setRules(null);
  });
  const pw = weigh(box ? inPkt(box) : []);
  const p = ruleOf(box); const shelf = box && vaultBoxes.find((x) => x.id === box.id); const kept = box && !isPkt(box) ? packetsOf(vaultBoxes, box.id) : []; const total = shelf ? boxTotals(shelf, kept) : null;
  // packets of this box that are out now, wholly or in part: said below the box, never counted in it
  const gone = box && !isPkt(box) ? packetsOf(boxes ?? [], box.id).flatMap((b) => { const o = outOf(b, away); return o ? [{ b, o }] : []; }) : [];
  const lots = shelf && !isPkt(shelf) ? boxLots(shelf, kept, codes, (id) => { const c = chocOf(id); return c ? [c[4], c[5]] : null; }) : [];

  // ── packets, and the boxes for separated pieces: blocks and seeds ──
  const addBlocks = async (raw: string) => {
    if (!raw.trim()) return; setSaid(''); setChoose(null); setMsg('');
    setBusy(true); if (await scanLots(raw)) { setBusy(false); setScan(''); return; }   // a batch or packet label into a box: the packet goes whole, never piece by piece
    const r = await findBlocks(raw, boxes ?? []); setBusy(false); setScan('');
    if (!r) { setMsg('Could not look that up. Check the internet and try again.'); return; }
    const ok = r.blocks.filter((f) => f.in_lab && !(box && inPkt(box).some((i) => i.id === f.id))); const away = r.blocks.filter((f) => !f.in_lab);
    setBlk((a) => [...a, ...ok.filter((f) => !a.some((x) => x.id === f.id))]);
    setMsg([r.missing, away.length && `Not in the lab: ${away.map((f) => `${foundName(f)} (${f.status.replace(/_/g, ' ')})`).join(', ')}`].filter(Boolean).join(' · '));
  };
  const putBlocks = () => box && person && blk.length && signIn(`Put ${words(idsOf(blk).block_ids.length, idsOf(blk).seed_ids.length)} in ${isPkt(box) ? box.box_no : boxTitle(box)}`, async (by) => {
    await act('box.put', { box_id: box.id, ...idsOf(blk), ...by }, person.id);
    const moved = new Set(blk.map((f) => f.id));
    local((bs) => bs.map((b) => (b.id === box.id ? withIn(without(b, moved), blk) : without(b, moved))));
    setBlk([]);
  });
  const takeBlock = (i: Item, done?: () => void) => box && person && takeOut(`Take ${peShown(i.no, i).code} out of ${boxName(box)}`, async (by) => {
    await act('box.take', { ...(i.type === 'seed' ? { seed_ids: [i.id] } : { block_ids: [i.id] }), ...by }, person.id);
    local((bs) => bs.map((b) => (b.id === box.id ? without(b, new Set([i.id])) : b)));
    done?.();
  });
  const lookPkt = async () => {
    if (!newPkt?.code.trim()) return; setBusy(true); const r = await findBlocks(newPkt.code, boxes ?? []); setBusy(false);
    if (!r) { setNewPkt({ ...newPkt, msg: 'Could not look that up. Check the internet and try again.' }); return; }
    const ok = r.blocks.filter((f) => f.in_lab);
    setNewPkt({ ...newPkt, found: ok, name: newPkt.name || [ok[0]?.run, newPkt.code.trim().toUpperCase()].filter(Boolean).join(' · '),
      msg: [r.missing, r.blocks.length > ok.length && `${r.blocks.length - ok.length} not in the lab (left out)`,
        ok.some((f) => f.box_no) && `already in a packet: ${ok.filter((f) => f.box_no).map((f) => `${foundName(f)} (${f.box_no})`).join(', ')} – will move`].filter(Boolean).join(' · ') });
  };
  /** lots of this box (or this packet) into the chosen box, or kept out of every box: one Admin PIN */
  const place = (lots: PlaceLot[], toBox: string, done?: () => void) => { const t = store.find((x) => x.id === toBox) ?? null; if (!person || !lots.length || (toBox !== 'out' && !t)) return;
    const move = (reason?: string) => askAdmin(t ? `Put ${lots.length === 1 ? 'it' : `${lots.length} lots`} in ${boxTitle(t)}` : 'Keep out of the boxes', async (id) => {
      await placeLots(lots, t && { id: t.id, name: boxTitle(t) }, id, person.id, reason); const ids = new Set(lots.map((l) => l.id)); const took = (boxes ?? []).filter((b) => b.id !== t?.id).flatMap((b) => b.items.filter((i) => ids.has(i.id)));
      local((bs) => bs.map((b) => (ids.has(b.id) ? { ...b, in_box_id: t?.id ?? null, in_box_no: t?.box_no ?? null } : b.id === t?.id ? { ...b, items: [...b.items, ...took] } : without(b, ids)))); setTo(null); done?.(); });
    // out of a box it lies in = a take-out: why, first
    if (!t && box && (isPkt(box) ? box.in_box_id : true)) setWhy({ title: 'Keep out of the boxes', run: move }); else move(); };
  const makePkt = () => newPkt && person && gate('New packet', async () => {
    const id = uuid(); const found = newPkt.found ?? [];
    await act('box.create', { box_id: id, name: newPkt.name.trim() || null, location_id: newPkt.location || null, purpose: 'packet', ...idsOf(found) }, person.id);
    const moved = new Set(found.map((f) => f.id));
    local((bs) => [...bs.map((b) => without(b, moved)), withIn({ id, box_no: 'PKT (no. on sync)', name: newPkt.name.trim() || null,
      location: laser?.locations.find((l) => l.id === newPkt.location)?.name ?? null, note: null, purpose: 'packet', auto_fill: false, items: [] }, found)]);
    setNewPkt(null); router.push(`/packet?id=${id}`);
  });

  const scanAnswer = box && !isPkt(box) && <>
    {said && <p role="status" className="text-sm font-semibold text-emerald-800">{said}</p>}
    {choose?.choose && <><p role="status" className="text-sm font-semibold text-amber-800">{choose.text}</p><ScanChoice options={choose.choose} onPick={(o) => o.pick()} onClose={() => setChoose(null)} /></>}
    {pkIn.length > 0 && <>
      <List>{pkIn.map((id) => { const p = boxes?.find((b) => b.id === id); return p && <Row key={id} chevron={false} title={pktTitle(p)} sub={`${pktTitle(p) !== p.box_no ? `${p.box_no} · ` : ''}${inPkt(p).length} pcs · ${ctText(weigh(inPkt(p)))}${p.in_box_no ? ` · now in ${p.in_box_no}: will move here` : ''}`}
        right={<button type="button" className="h-10 px-3 text-sm font-semibold text-red-700" onClick={() => setPkIn((a) => a.filter((x) => x !== id))}>Remove</button>} />; })}</List>
      <Button big full kind={adding.length || blk.length ? 'secondary' : 'primary'} onClick={() => place(pkIn.map((id) => ({ type: 'packet', id })), box.id, () => { setPkIn([]); setSaid(''); })}>Put {pkIn.length === 1 ? 'the packet' : `${pkIn.length} packets`} in {boxName(box)} · Admin PIN</Button></>}
  </>;

  // blocks and seeds alike, in a packet or straight into a box for separated pieces (owner 25-12-2026)
  const putForm = box && edit && <section className="surface space-y-2 rounded-2xl p-4" aria-label="Put pieces in">
    <h2 className="font-semibold">Put blocks or seeds in this {isPkt(box) ? 'packet' : 'box'}</h2>
    <form onSubmit={(e) => { e.preventDefault(); void addBlocks(scan); }} className="flex gap-2">
      <input className={input} value={scan} onChange={(e) => setScan(e.target.value)} aria-label="Scan or type block or seed" placeholder="Scan block or seed label, or type B22408, S20140, C1073 …" autoFocus />
      <Button type="submit" disabled={busy}>Add</Button></form>
    {msg && <p role="alert" className="text-sm text-amber-800">{msg}</p>}
    {scanAnswer}
    {blk.length > 0 && <>
      <List>{blk.map((f) => <Row key={f.id} chevron={false} title={<><PeCode no={f.no} hint={foundHint(f)} />{f.weight != null ? ` · ${Number(f.weight).toFixed(2)} ct` : ''}</>}
        sub={[f.seed && 'Seed', f.hold && `On hold: ${f.hold}`, f.height != null && `H ${Number(f.height).toFixed(2)} mm`, f.run, f.box_no && `now in ${f.box_no}: will move here`].filter(Boolean).join(' · ')}
        right={<button className="h-10 px-3 text-sm font-semibold text-red-700" onClick={() => setBlk((a) => a.filter((x) => x.id !== f.id))}>Remove</button>} />)}</List>
      <Button big full onClick={putBlocks}>Put {words(blk.filter((f) => !f.seed).length, blk.filter((f) => f.seed).length)} in {isPkt(box) ? pktTitle(box) : boxName(box)} · sign with PIN</Button></>}
  </section>;

  const keptBox = store.find((x) => x.id === box?.in_box_id);
  const out = box && isPkt(box) ? outOf(box, away) : null; const allOut = !!out && !out.rest; const sent = allOut ? out.sentCt : null;
  const parts = box && isPkt(box) && !inPkt(box).length ? partsOf(boxes ?? [], box).filter((x) => inPkt(x).length) : [];
  if (box && isPkt(box)) return (
    <Page back wide title={pktTitle(box)} sub={[box.location ?? 'Packet of pieces', repeatsTitle(box.name, pktTitle(box)) || box.name === pktTitle(box) ? null : box.name, pktTitle(box) !== box.box_no ? box.box_no : null].filter(Boolean).join(' · ')}>
      {!named && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm font-medium text-amber-900">{noParam} is the part that was issued. This is {pktTitle(box)}, what stayed.</p>}
      <div className="grid grid-cols-3 gap-2 text-center" aria-label="Packet totals">
        {([['Pieces', String(inPkt(box).length)], sent != null ? ['Sent ct', sent.toFixed(2)] : ['Total ct', ctNum(inPkt(box))], sent != null ? ['On record ct', ctNum(inPkt(box))] : pw.missing && pw.ct != null ? ['Not weighed', String(pw.missing)] : ['Avg ct', pw.ct == null ? '—' : (pw.ct / inPkt(box).length).toFixed(2)]] as const).map(([k, v]) => (
          <div key={k} className="surface rounded-2xl p-2"><div className="text-xl font-bold tabular-nums">{v}</div><div className="text-xs text-slate-500">{k}</div></div>))}
      </div>
      {out && <p role="status" aria-label="Out now" className="rounded-2xl bg-amber-50 p-3 text-sm font-medium text-amber-900">{outText(out)}{out.rest ? ` · ${out.rest} still in the packet` : ''}{sent != null ? '. Sent ct is the scale reading at issue.' : ''}</p>}
      {parts.length > 0 && <section aria-label="Split into" className="surface rounded-2xl p-3 text-sm text-slate-900"><p className="text-slate-600">Empty: its pieces went on as</p>
        {parts.map((x) => { const o = outOf(x, away); return <Link key={x.id} href={`/packet?id=${x.id}`} className="flex min-h-11 flex-wrap items-center gap-x-2 font-semibold underline">{pktTitle(x)}<span className="text-xs font-normal text-slate-500">{x.box_no}</span><span className="font-normal">{o && !o.rest ? outText(o) : `${inPkt(x).length} ${inPkt(x).length === 1 ? 'pc' : 'pcs'}`}</span></Link>; })}</section>}
      {/* Lab Office (owner 26-12-2026): straight from the packet to Issue to polish, every piece picked */}
      {inPkt(box).length > 0 && person && person.role !== 'polish' && mayAct(person.role, isOwner(person, boot), 'polish.work') && can('polish.work') && <Button big full href={`/polish?packet=${box.id}`}>Issue to polish</Button>}
      <div className="grid grid-cols-2 gap-2">
        <Button kind="secondary" full onClick={() => router.push(home(box, '&print=label'))}>Print packet label</Button>
        <Button kind="secondary" full onClick={() => router.push(home(box, '&print=list'))}>Print contents list</Button>
        {inPkt(box).length > 0 && <div className="col-span-2"><Button kind="secondary" full onClick={() => router.push(`/labels?pkt=${box.id}`)}>Print the {inPkt(box).length} {box.seeds?.length ? 'piece' : 'block'} labels</Button></div>}
      </div>
      {!parts.length && <section className="surface space-y-2 rounded-2xl p-3" aria-label="Kept in">
        <div className="flex min-h-11 flex-wrap items-center gap-x-3"><span className="shrink-0 text-sm text-slate-600">{allOut ? 'Out now, not in a box. Its place' : 'Kept in'}</span>{keptBox ? <BoxMark b={keptBox} /> : <span className="font-semibold text-slate-700">{box.in_box_no ?? 'No box'}</span>}
          {edit && admin && !allOut && <button type="button" aria-expanded={to != null} className="ml-auto min-h-11 px-1 text-sm font-semibold text-slate-900 underline" onClick={() => setTo(to == null ? '' : null)}>{to == null ? (keptBox ? 'Move' : 'Put in a box') : 'Close'}</button>}</div>
        {to != null && !allOut && <><BoxPick boxes={store.filter((x) => x.id !== box.in_box_id && mayHold(x, { states: inPkt(box).map((i) => i.state) }))} value={to} none={box.in_box_id ? 'Keep it out of the boxes' : undefined} onChange={setTo} />
          <Button full disabled={!to} onClick={() => place([{ type: 'packet', id: box.id }], to)}>Save · Admin PIN</Button></>}
      </section>}
      <p className="rounded-2xl bg-slate-500/10 p-3 text-sm text-slate-900">Plastic packet of separated blocks and seeds. A piece leaves the packet by itself when it is issued (laser, polish, owner) or its batch goes back into a machine.</p>
      {putForm}
      <PacketPieces key={box.id} box={box} onTake={edit && admin ? takeBlock : undefined} />
      {pinEl}
    </Page>);

  /** Excel of one box, or of all of them: the builder is loaded on the tap and only here on the phone (nothing of it on the server) */
  const exportList = async (only: Box | null) => {
    if (typeof window === 'undefined') return;
    const x = await import('@/lib/boxExport');
    const listOf = (b: Box) => boxLots(vaultBoxes.find((x) => x.id === b.id) ?? b, packetsOf(vaultBoxes, b.id), codes, (id) => { const c = chocOf(id); return c ? [c[4], c[5]] : null; });
    const loosePk = loosePackets(boxes ?? []).map((b) => vaultBoxes.find((x) => x.id === b.id)!).filter((b) => inPkt(b).length);
    const lists = only ? [{ box: only, lots: listOf(only) }] : [...store.map((b) => ({ box: b as Box | null, lots: listOf(b) })),
      ...(loosePk.length ? [{ box: null, lots: boxLots({ id: 'no-box', box_no: '', name: null, location: null, note: null, items: [] }, loosePk, codes) }] : [])];
    await loadPeNames(lists.flatMap((l) => l.lots.flatMap((y) => [y.no, ...y.parts.map((i) => i.no)])));
    const ctx = { name: (no: string, i?: Item) => peShown(no, i && { machine: i.machine, run: i.run, cell: i.cell, size: i.length }), codes, notIn };
    x.download(x.fileName(only ? boxTitle(only) : 'All boxes'), only ? x.boxWorkbook(only, lists[0].lots, ctx) : x.allWorkbook(lists, ctx));
  };
  const checker = !!person && (person.role === 'admin' || isOwner(person, boot));

  if (box && checking && checker) return (<>
    <PhysicalCheck key={box.id} box={shelf ?? box} boxes={vaultBoxes} lots={lots} codes={codes} store={store} by={person.name} canAct={edit && admin}
      onPlace={place} onTake={(i, done) => (i.type ? takeBlock(i, done) : take(i, done))} onLeave={() => router.replace(`/boxes?box=${box.id}`)}
      onSign={edit && admin ? (c, done) => person && askAdmin(`Sign the check of ${boxTitle(box)}`, async (id) => { await act('box.check', { check_id: uuid(), box_id: box.id, ...c, signed_by: id }, person.id); done(); }) : undefined} />
    {pinEl}
  </>);

  if (box) return (
    <Page back wide title={<BoxMark b={box} />} sub={box.location ?? undefined}>
      <div className="grid grid-cols-3 gap-2 text-center" aria-label="Box totals">
        {/* owner 20-12-2026: totals include the packets in the box (25-12-2026: and the seeds in them) */}
        {total && ([piecesOnly(box) ? ['Packets', String(total.pk)] : [total.pk ? `${total.ch} CH + ${total.pk} PK` : 'Chocolates', String(total.ch + total.pk)],
          [piecesOnly(box) && total.pcs ? words(total.blocks, total.seeds) : 'Pieces', String(total.pcs)], ['Total ct', ctText(total.ct).replace(/ ct\b/, '')]] as const).map(([k, v]) => (
          <div key={k} className="surface rounded-2xl p-2"><div className="text-xl font-bold tabular-nums">{v}</div><div className="text-xs text-slate-500">{k}</div></div>))}
      </div>
      {box.last_check && <p data-last-check className={`text-sm ${lastCheckText(box.last_check).tone}`}>{lastCheckText(box.last_check).text}</p>}
      <div className="grid grid-cols-2 gap-2">
        <Button kind="secondary" full onClick={() => router.push(`/boxes?box=${box.id}&print=label`)}>Print box label</Button>
        <Button kind="secondary" full onClick={() => router.push(`/boxes?box=${box.id}&print=list`)}>Print contents list</Button>
        <div className={checker ? '' : 'col-span-2'}><Button kind="secondary" full onClick={() => void exportList(box)}>Export Excel</Button></div>
        {checker && <Button kind="secondary" full onClick={() => router.push(`/boxes?box=${box.id}&check=1`)}>Physical check</Button>}
        {!!manifest?.length && <div className="col-span-2"><Button full onClick={() => router.push(`/boxlabels?box=${box.id}&no=${encodeURIComponent(box.box_no)}`)}>Print all labels in {boxName(box)} · {manifest.length}</Button></div>}
      </div>
      {!isPkt(box) && <SendBox key={box.id} boxId={box.id} boxNo={box.box_no} open={sp.get('send')} />}
      <Tabs value={tab} onChange={setTab} items={[['stock', 'In the box'], ['ledger', 'Ledger (IN / OUT)']]} />
      {tab === 'ledger' ? <>{!isPkt(box) && <BoxSends boxId={box.id} />}<BoxLedger key={box.id} boxId={box.id} title={boxName(box)} /></> : <>
      <section className={`rounded-2xl bg-slate-500/10 p-3 text-sm text-slate-900 ${box.role ? ROLE_COLOR[box.role].strip : ''}`} aria-label="Box rule">
        <div className="flex items-center justify-between gap-2"><b>{p.label}</b>{edit && !rules && !box.role && <button className="text-sm font-semibold text-slate-900 underline" onClick={() => setRules({ name: box.name ?? '', purpose: box.purpose ?? 'any', auto: !!box.auto_fill })}>Change rules</button>}</div>
        <p>{p.rule}.</p>
        <p className="mt-1 text-xs">{piecesOnly(box) ? `Pieces come in with their packet (open the packet and choose ${boxName(box)} under “Kept in”), or scan them here. Each lot needs an Admin’s PIN.`
          : `${box.auto_fill ? 'New chocolates go in by themselves when a cycle ends (or old stock is added).' : 'Chocolates go in when scanned here.'} Issued to the laser → out of the box; a recalled laser issue goes to the Laser Box.`}</p>
        {piecesOnly(box) && !!total?.ch && <p role="alert" className="mt-1 font-semibold text-amber-800">{total.ch === 1 ? 'A whole chocolate is' : `${total.ch} whole chocolates are`} in this box: take {total.ch === 1 ? 'it' : 'them'} out.</p>}
        {rules && <div className="mt-2 space-y-2">
          <input className={input} value={rules.name} onChange={(e) => setRules({ ...rules, name: e.target.value })} aria-label="Box name" placeholder="Box name" />
          {!piecesOnly(box) && <><select className={input} value={rules.purpose} onChange={(e) => setRules({ ...rules, purpose: e.target.value as Purpose })} aria-label="What goes in this box">
            {BOX_KINDS.map((k) => <option key={k} value={k}>{PURPOSE[k].label}</option>)}</select>
          <label className="flex min-h-12 items-center gap-3"><input type="checkbox" className="h-5 w-5" checked={rules.auto} onChange={(e) => setRules({ ...rules, auto: e.target.checked })} aria-label="Fill by itself" />
            <span>New chocolates go in by themselves</span></label></>}
          <div className="grid grid-cols-2 gap-2"><Button kind="ghost" full onClick={() => setRules(null)}>Cancel</Button><Button full onClick={saveRules}>Save · sign with PIN</Button></div>
        </div>}
      </section>
      {edit && !piecesOnly(box) && <section className="surface space-y-2 rounded-2xl p-4" aria-label="Put chocolates in this box">
        <h2 className="font-semibold">Put chocolates in this box</h2>
        <form onSubmit={(e) => { e.preventDefault(); if (scan.trim()) void addCodes(scan); }} className="flex gap-2">
          <input className={input} value={scan} onChange={(e) => setScan(e.target.value)} aria-label="Scan or type chocolate" placeholder="Scan label or type C1004, C1005 …" autoFocus />
          <Button type="submit">Add</Button></form>
        {msg && <p role="alert" className="text-sm text-amber-800">{msg}</p>}
        {scanAnswer}
        {adding.length > 0 && <>
          <List>{adding.map((id) => { const c = chocOf(id); const from = where.get(id);
            return <Row key={id} chevron={false} title={<><PeCode no={c?.[1] ?? id} hint={{ machine: c?.[11], run: c?.[14] }} />{c?.[3] != null ? ` · ${Number(c[3]).toFixed(2)} ct` : ''}</>} sub={from ? `now in ${from.box_no}: will move here` : c?.[11] ?? ''}
              right={<button className="h-10 px-3 text-sm font-semibold text-red-700" onClick={() => setAdding((a) => a.filter((x) => x !== id))}>Remove</button>} />; })}</List>
          <Button big full onClick={save}>Put {adding.length} in {boxName(box)} · sign with PIN</Button></>}
      </section>}
      {piecesOnly(box) && putForm}
      <BoxContents key={box.id} find={sp.get('find')} byId={numberOf} boxId={box.id} lots={lots} pills={!piecesOnly(box)} onTake={edit && admin ? (i) => (i.type ? takeBlock(i) : take(i)) : undefined} notIn={notIn} onMove={edit && admin ? { boxes: store.filter((x) => x.id !== box.id), usual: box.role === 'hold_laser' ? 'laser' : null, go: place } : undefined} />
      {gone.length > 0 && <section aria-label="Out of this box">
        <h2 className="mb-2 text-[15px] font-semibold text-slate-700">Out now, not in this box ({gone.length})</h2>
        <List>{gone.map(({ b, o }) => <Row key={b.id} wrap href={`/packet?id=${b.id}`} title={pktTitle(b)} sub={`${outText(o)}${o.rest ? ` · ${o.rest} still here` : ''}`} />)}</List></section>}
      </>}
      {pinEl}
    </Page>);

  const inNoBox = loosePackets(boxes ?? []), loose = inNoBox.map((b) => vaultBoxes.find((x) => x.id === b.id)!).filter((b) => inPkt(b).length), bare = inNoBox.filter((b) => !inPkt(b).length).length;
  // title = the self-decoding code; custody / job info (e.g. the name LJ/0043 · Paresh) on the line under it, never in the title
  const pktRow = (b: Box) => { const k = store.find((x) => x.id === b.in_box_id); const rest = [b.location, repeatsTitle(b.name, pktTitle(b)) ? null : b.name, pktTitle(b) !== b.box_no ? b.box_no : null].filter(Boolean).join(' · ');
    return <Row key={b.id} href={`/packet?id=${b.id}`} title={pktTitle(b)} sub={<>{`${inPkt(b).length} pcs · ${ctText(weigh(inPkt(b)))}`}{k && <span className="block"><BoxMark b={k} /></span>}{rest && <span className="block">{rest}</span>}</> as ReactNode} />; };
  return (
    <Page back title="Boxes & packets" sub="Where the chocolates and separated blocks are kept">
      {err && <p role="alert" className="text-sm text-amber-800">{err}</p>}
      {noParam && boxes && !box && <p role="alert" className="text-sm text-amber-800">{noParam} not found.</p>}
      {boxes && <NoBoxBanner />}
      <BoxWaiting />
      {edit && !newBox && !newPkt && <div className="grid grid-cols-2 gap-2">
        <Button full onClick={() => setNewBox({ name: '', purpose: 'any', auto: false, location: laser?.locations.find((l) => /laser/i.test(l.name))?.id ?? '' })}>+ New box</Button>
        <Button kind="secondary" full onClick={() => setNewPkt({ code: '', name: '', location: '', found: null, msg: '' })}>+ New packet</Button></div>}
      {edit && newBox && (
        <section className="surface space-y-2 rounded-2xl p-4" aria-label="New box">
          <input className={input} value={newBox.name} onChange={(e) => setNewBox({ ...newBox, name: e.target.value })} aria-label="Box name" placeholder="Name (e.g. Laser holder 1, shelf 2)" />
          <select className={input} value={newBox.purpose} onChange={(e) => setNewBox({ ...newBox, purpose: e.target.value as Purpose })} aria-label="What goes in this box">
            {BOX_KINDS.map((k) => <option key={k} value={k}>{PURPOSE[k].label}</option>)}</select>
          <p className="text-xs text-slate-500">{PURPOSE[newBox.purpose].rule}.</p>
          <label className="flex min-h-12 items-center gap-3"><input type="checkbox" className="h-5 w-5" checked={newBox.auto} onChange={(e) => setNewBox({ ...newBox, auto: e.target.checked })} aria-label="Fill by itself" />
            <span>New chocolates go in by themselves</span></label>
          <select className={input} value={newBox.location} onChange={(e) => setNewBox({ ...newBox, location: e.target.value })} aria-label="Where is the box">
            <option value="">Where is the box…</option>{(laser?.locations ?? []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          <div className="grid grid-cols-2 gap-2"><Button kind="ghost" full onClick={() => setNewBox(null)}>Cancel</Button><Button full onClick={create}>Create · sign with PIN</Button></div>
        </section>)}
      {edit && newPkt && (
        <section className="surface space-y-2 rounded-2xl p-4" aria-label="New packet">
          <form onSubmit={(e) => { e.preventDefault(); void lookPkt(); }} className="flex gap-2">
            <input className={input} value={newPkt.code} onChange={(e) => setNewPkt({ ...newPkt, code: e.target.value, found: null })} aria-label="Chocolate, batch or blocks" placeholder="Chocolate (C1073), batch, blocks or a code" autoFocus />
            <Button type="submit" disabled={busy}>Find</Button></form>
          {newPkt.msg && <p role="alert" className="text-sm text-amber-800">{newPkt.msg}</p>}
          {newPkt.found && (newPkt.found.length ? <List>{newPkt.found.map((f) => <Row key={f.id} chevron={false} title={<><PeCode no={f.no} hint={foundHint(f)} />{f.weight != null ? ` · ${Number(f.weight).toFixed(2)} ct` : ' · not weighed'}</>}
            sub={[f.height != null && `H ${Number(f.height).toFixed(2)} mm`, f.run].filter(Boolean).join(' · ')}
            right={<button className="h-10 px-3 text-sm font-semibold text-red-700" onClick={() => setNewPkt({ ...newPkt, found: newPkt.found!.filter((x) => x.id !== f.id) })}>Remove</button>} />)}</List>
            : <p className="text-sm text-slate-600">No blocks or seeds in the lab for that. You can still make an empty packet and scan pieces into it.</p>)}
          <input className={input} value={newPkt.name} onChange={(e) => setNewPkt({ ...newPkt, name: e.target.value })} aria-label="Packet name" placeholder="Name (e.g. PE04 MAY01-26 · C1073)" />
          <select className={input} value={newPkt.location} onChange={(e) => setNewPkt({ ...newPkt, location: e.target.value })} aria-label="Where is the packet">
            <option value="">Where is the packet…</option>{(laser?.locations ?? []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          <div className="grid grid-cols-2 gap-2"><Button kind="ghost" full onClick={() => setNewPkt(null)}>Cancel</Button>
            <Button full onClick={makePkt}>{newPkt.found?.length ? `Make packet of ${newPkt.found.length}` : 'Make packet'} · sign with PIN</Button></div>
        </section>)}
      {boxes && boxes.filter((b) => !isPkt(b)).length === 0 && <Empty>No boxes yet.</Empty>}
      {/* one search over everything in the boxes, typed or scanned (28-12-2026); the packets themselves are listed inside their box (owner 25-12-2026) */}
      {boxes && boxes.length > 0 && <>
        <FindInBoxes boxes={boxes} away={away} codes={codes} value={pq} onChange={setPq} byId={numberOf} />
        {store.length > 0 && <Button kind="secondary" full onClick={() => void exportList(null)}>Export all boxes</Button>}
      </>}
      {store.length > 0 && <List>{store.map((b) => (
        <Row key={b.id} wrap edge={b.role ? ROLE_COLOR[b.role].strip : undefined} href={`/boxes?box=${b.id}`} title={<BoxMark b={b} />} sub={<><span className="block font-medium text-slate-800">{totalsText(b, boxTotals(vaultBoxes.find((x) => x.id === b.id) ?? b, packetsOf(vaultBoxes, b.id)))}</span>
          {[b.role ? ruleOf(b).rule : ruleOf(b).label, b.auto_fill && !piecesOnly(b) ? 'fills by itself' : null, b.location].filter(Boolean).join(' · ')}{b.last_check && <span data-last-check className={`block ${lastCheckText(b.last_check).tone}`}>{lastCheckText(b.last_check).text}</span>}</>} />))}</List>}
      {/* only packets that lie in no box: the others are in their box's list */}
      {pq.trim().length < 2 && loose.length > 0 && <section aria-label="Packets in no box">
        <h2 className="mb-2 text-[15px] font-semibold text-slate-700">Packets in no box ({loose.length})</h2>
        <List>{loose.map(pktRow)}</List>
        {bare > 0 && <p className="px-1 pt-1 text-sm text-slate-600">{bare} empty packet{bare === 1 ? '' : 's'} not listed: search by number to open one.</p>}</section>}
      {pinEl}
    </Page>);
}

