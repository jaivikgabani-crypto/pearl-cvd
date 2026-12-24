'use client';
// Storage boxes (owner 09-12-2026): chocolates are organised in boxes / holders (waiting for the laser, final chocolates, …). Each box has
// a number (BOX-1 …) and a label to stick on it; scanning that label opens the box and lists what is inside. Chocolates go
// in by scanning their labels (or typing C1004); a chocolate leaves its box by itself when it is issued to the laser.
// Packets (owner 15-12-2026): a plastic packet holding the blocks separated from one chocolate (PKT-1 …) is a box with purpose
// 'packet': only blocks go in it, its label lists nothing but scanning it shows every block with weight and height.
// ?box=<id> or ?no=BOX-3 / PKT-2 opens one box · &print=label | list prints the box label (50 × 30 mm) or the contents sheet (A4).
import { peShown, usePeNames } from '@/lib/peNames';
import { PeCode } from '@/components/PeCode';
import { useRouter, useSearchParams } from 'next/navigation';
import QRCode from 'qrcode';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useKept } from '@/lib/keep';
import { usePinGate } from '@/components/SignOff';
import { Button, Empty, List, Page, Row } from '@/components/ui';
import { kvSaveSoon, memGet, memLoad, memSet } from '@/lib/db';
import { act } from '@/lib/floor';
import { useLaser } from '@/lib/laser';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { fromShortCode, normalizeScan, parseLabel } from '@/lib/shortcode';
import { supabase } from '@/lib/supabase';
import { printDoc } from '@/lib/print';
import { isOwner } from '@/lib/desk';
import { type HoldTag, packetHoldTag } from '@/lib/hold';
import { type PacketInfo, packetMatch, packetTitle, usePacketCodes } from '@/lib/packets';
import { type ManifestRow, useManifest } from '@/lib/manifest';

type Item = { id: string; type?: 'block' | 'seed'; cell?: number | null; no: string; code: string | null; weight: number | null; pcs: number | null; height: number | null; color: string | null; run: string | null; machine: string | null; ended: string | null; final?: boolean; misfit?: string | null; /** OK / REJECT while it is on hold (0164) */ hold?: HoldTag | null; length?: number | null; width?: number | null };
type Purpose = 'laser' | 'final' | 'any' | 'packet';
type Found = { id: string; no: string; code: string | null; weight: number | null; height: number | null; status: string; in_lab: boolean; box_no: string | null; run: string | null };
type Box = { id: string; box_no: string; name: string | null; location: string | null; location_id?: string | null; note: string | null; purpose?: Purpose; auto_fill?: boolean; in_box_id?: string | null; in_box_no?: string | null; created_at?: string | null; items: Item[]; /** seeds kept in a packet with its blocks (0163) */ seeds?: Item[] };
// box rules (owner 09-12-2026): what may go in a box
const PURPOSE: Record<Purpose, { label: string; rule: string }> = {
  laser: { label: 'Hold for laser', rule: 'Only chocolates waiting for their laser job: cycle ended (intermediate) and final chocolates waiting for seed removal' },
  final: { label: 'Final chocolates', rule: 'Only final chocolates' },
  any: { label: 'Anything', rule: 'Any chocolate in stock' },
  packet: { label: 'Packet of pieces', rule: 'A plastic packet holding the blocks separated from a chocolate' } };
const BOX_KINDS: Purpose[] = ['laser', 'final', 'any'];
const isPkt = (b: Box | null | undefined) => b?.purpose === 'packet';
/** scanned / typed blocks, chocolates (C1073: its separated blocks) or batches (P1091) → blocks in the lab */
const findBlocks = async (raw: string) => {
  const codes = (/^PEARL/i.test(raw.trim()) ? [normalizeScan(raw), parseLabel(raw)?.no ?? ''] : raw.split(/[\s,]+/)).map((x) => x.trim()).filter(Boolean);
  const { data, error } = await supabase().rpc('packet_find', { p_codes: codes.map((c) => (/^C\d+$/i.test(c) ? fromShortCode(c) : c)) });
  if (error) return null;
  return data as { blocks: Found[]; missing: string[] };
};
const foundItem = (f: Found): Item => ({ id: f.id, type: 'block', no: f.no, code: f.code, weight: f.weight, pcs: 1, height: f.height, color: null, run: f.run, machine: null, ended: null });
const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';
// rounded half-up to 0.01 ct (142.205 → 142.21, not the float's 142.20)
const ct = (items: Item[]) => Math.round(items.reduce((t, i) => t + Number(i.weight ?? 0), 0) * 100 + 1e-6) / 100;
const pcsOf = (items: Item[]) => items.reduce((t, i) => t + (i.pcs ?? 0), 0);
// organised by machine number (owner 09-12-2026): PE01, PE02 … then the chocolate number
const byMachine = (a: Item, b: Item) => (a.machine ?? '~').localeCompare(b.machine ?? '~', undefined, { numeric: true }) || a.no.localeCompare(b.no, undefined, { numeric: true });
const title = (b: Box) => `${b.box_no}${b.name ? ` · ${b.name}` : ''}`;

function useBoxes() {
  const [boxes, setBoxes] = useState<Box[] | null>(() => memGet<Box[]>('boxes') ?? null); const [err, setErr] = useState('');
  const load = useCallback(async () => {
    const c = await memLoad<Box[]>('boxes'); if (c) setBoxes(c);
    if (!navigator.onLine) { if (!c) setErr('Needs internet the first time.'); return; }
    const { data, error } = await supabase().rpc('box_board');
    if (error) { if (!c) setErr(/NOT_ALLOWED/.test(error.message) ? 'Could not load boxes: switch person once with internet.' : 'Could not load. Try again.'); return; }
    memSet('boxes', data); setBoxes(data as Box[]); setErr(''); kvSaveSoon({ boxes: data });
  }, []);
  useEffect(() => { void load(); }, [load]);
  const local = useCallback((f: (b: Box[]) => Box[]) => { const next = f(memGet<Box[]>('boxes') ?? []); memSet('boxes', next); setBoxes(next); setTimeout(() => void load(), 4000); setTimeout(() => void load(), 12000); }, [load]);
  return { boxes, err, local };
}

function Qr({ value, className }: { value: string; className: string }) {
  const [svg, setSvg] = useState('');
  useEffect(() => { void QRCode.toString(value, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 }).then(setSvg); }, [value]);
  return <div className={`${className} [&_svg]:h-full [&_svg]:w-full`} style={{ shapeRendering: 'crispEdges' }} aria-label={`QR code ${value}`} dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** a packet by its code; a storage box (BOX-3) has no code, its number is its name */
/** everything in a packet: its blocks, then the seeds kept with them (owner 24-12-2026) */
const inPkt = (b: Box) => [...b.items, ...(b.seeds ?? [])];
const pieceWord = (b: Box) => { const n = b.items.length, m = b.seeds?.length ?? 0; return `${n} block${n === 1 ? '' : 's'}${m ? ` + ${m} seed${m === 1 ? '' : 's'}` : ''}`; };
const tagOf = (b: Box) => packetHoldTag(b.name, inPkt(b).map((i) => i.hold));   // its held pieces, else its name
const boxName = (b: Box) => (isPkt(b) ? peShown(b.box_no).code : b.box_no);
/** packet label (owner 15-12-2026): machine number + run name highlighted (the company knows a packet by them), total weight, pieces (very important), average height */
function PacketLabel({ b, code }: { b: Box; code?: string }) {
  // one batch: machine number on top, the run name under it (batch_ident starts with the machine: not repeated)
  const keys = [...new Map(b.items.filter((i) => i.run || i.machine).map((i) => [`${i.machine}|${i.run}`, i])).values()];
  const one = keys.length === 1 ? keys[0] : null;
  const mc = one?.machine ?? null; const run = one?.run && mc && one.run.startsWith(`${mc} `) ? one.run.slice(mc.length + 1).replace(/^[·\s]+/, '') : one?.run ?? null;
  const all = inPkt(b); const tag = tagOf(b);
  const hs = all.map((i) => Number(i.height) || 0).filter((x) => x > 0);
  return (
    <div className="label mx-auto flex h-[30mm] w-[50mm] items-center gap-[1.2mm] overflow-hidden rounded border border-slate-300 bg-white px-[1.2mm] text-black">
      <Qr value={`PEARLBOX|${b.id}|${b.box_no}`} className="h-[22mm] w-[22mm] shrink-0" />
      <div className="min-w-0 flex-1 leading-none">
        <div className="flex items-center justify-between gap-[0.5mm]"><span className="min-w-0 truncate text-[7pt] font-black">{code ?? boxName(b)}</span><span className="flex items-center gap-[0.5mm]"><img src="/logo-mark-print.svg" alt="" width={673} height={867} className="h-[3mm] w-auto" /><span className="whitespace-nowrap text-[4.5pt] font-bold tracking-[0.04em]">PEARL EXIM</span></span></div>
        {keys.length > 0 && <div className="mt-[0.8mm] rounded-[0.6mm] bg-black px-[0.8mm] py-[0.6mm] font-black leading-[1.1] text-white [print-color-adjust:exact] [-webkit-print-color-adjust:exact]">
          {one ? <>{mc && <div className="text-[11pt]">{mc}</div>}{run && <div className="whitespace-nowrap text-[7.5pt]">{run}</div>}</> : <div className="text-[9pt]">{keys.length} batches</div>}</div>}
        {/* REJECT / OK of its held pieces, else from the packet's name, so two packets of one batch are told apart (owner 24-12-2026) */}
        {tag && !keys.length && <div aria-label="Sorted as" className="mt-[0.8mm] rounded-[0.6mm] border-[0.5mm] border-black px-[0.8mm] py-[0.4mm] text-center text-[11pt] font-black leading-none">{tag}</div>}
        <div className="mt-[0.8mm] text-[10pt] font-black">{ct(all).toFixed(2)} ct</div>
        <div className="mt-[0.6mm] flex items-center gap-[1mm] whitespace-nowrap text-[10pt] font-black">{all.length} pcs{tag && keys.length > 0 && <span aria-label="Sorted as" className="rounded-[0.5mm] border-[0.4mm] border-black px-[0.5mm] text-[7.5pt] leading-[1.15]">{tag}</span>}</div>
        {!!b.seeds?.length && <div className="mt-[0.4mm] whitespace-nowrap text-[6pt] font-bold">{pieceWord(b)}</div>}
        <div className="mt-[0.6mm] text-[7pt] font-bold">Avg H {hs.length ? (hs.reduce((t, x) => t + x, 0) / hs.length).toFixed(2) : '–'} mm</div>
      </div>
    </div>);
}

/** the label stuck on the box (50 × 30 mm): scan it to see what is inside */
function BoxLabel({ b, code }: { b: Box; code?: string }) {
  if (isPkt(b)) return <PacketLabel b={b} code={code} />;
  // a packet label carries one more line (pcs · ct): smaller QR and text so it all fits in 30 mm (owner 15-12-2026)
  const pkt = isPkt(b);
  return (
    <div className="label mx-auto flex h-[30mm] w-[50mm] items-center gap-[1.5mm] overflow-hidden rounded border border-slate-300 bg-white px-[1.5mm]">
      <Qr value={`PEARLBOX|${b.id}|${b.box_no}`} className={`${pkt ? 'h-[23mm] w-[23mm]' : 'h-[26mm] w-[26mm]'} shrink-0`} />
      <div className="min-w-0 flex-1 leading-tight">
        <div className="mb-[0.6mm] flex items-center gap-[0.8mm]"><img src="/logo-mark-print.svg" alt="" width={673} height={867} className="h-[3mm] w-auto" /><span className="whitespace-nowrap text-[6pt] font-bold tracking-[0.06em]">PEARL EXIM</span></div>
        <div className={`${pkt ? 'text-[12pt]' : 'text-[13pt]'} font-black leading-none`}>{boxName(b)}</div>
        {b.name && <div className={`mt-[0.6mm] line-clamp-2 ${pkt ? 'text-[7pt]' : 'text-[8pt]'} font-bold leading-tight`}>{b.name}</div>}
        {pkt && <div className="mt-[0.6mm] whitespace-nowrap text-[7pt] font-bold">{b.items.length} pcs · {ct(b.items).toFixed(2)} ct</div>}
        <div className={`mt-[0.6mm] ${pkt ? 'whitespace-nowrap text-[5.5pt]' : 'text-[7pt]'}`}>{pkt ? 'Scan: blocks inside' : 'Scan to see the pieces inside'}</div>
      </div>
    </div>);
}

/** A4 sheet of what is in the box, to keep with it */
/** one row of a box's contents list (owner 20-12-2026): chocolates AND the packets kept in the box, numbered 1…N in one table */
type SheetRow = { key: string; kind: 'CH' | 'PK'; code: string; machine: string | null; run: string | null; pcs: number; ct: number; h: number | null; color: string | null };
const tagged = (kind: 'CH' | 'PK', c: string) => (/^(CH|PK)\s*·/.test(c) ? c : `${kind} · ${c}`);
/** chocolates + packets in the box's stock-list order (0135 box_manifest Sr No., e.g. BOX-1), the rest after it by machine. The run falls
 *  back to the stock list's lot: old Kodllin chocolates (e.g. CH_476 · PE24) have no run on their cycle, so the column printed blank. */
function sheetRows(b: Box, packets: Box[], manifest: ManifestRow[] | null, info: Record<string, PacketInfo>): SheetRow[] {
  const chRow = (i: Item, m?: ManifestRow): SheetRow => ({ key: i.id, kind: 'CH', code: tagged('CH', m?.code ?? peShown(i.no, i).code), machine: i.machine ?? m?.machine ?? null, run: i.run ?? m?.lot ?? null,
    pcs: i.pcs ?? m?.pcs ?? 0, ct: Number(i.weight ?? 0), h: i.height != null ? Number(i.height) : null, color: i.color && i.color !== 'WHITE' ? i.color : null });
  const pkRow = (p: Box, m?: ManifestRow): SheetRow => { const its = inPkt(p); const hs = its.map((x) => Number(x.height)).filter((x) => x > 0); const pi = info[p.id];
    const code = m?.code ?? packetTitle(pi, p.box_no);
    return { key: p.id, kind: 'PK', code: tagged('PK', /^PKT-/i.test(code) && p.name ? p.name : code), machine: pi?.machine ?? m?.machine ?? null, run: pi?.run ?? m?.lot ?? null,
      pcs: its.length, ct: ct(its), h: hs.length ? Math.round((hs.reduce((a, x) => a + x, 0) / hs.length) * 100) / 100 : null, color: null }; };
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
  const allPcs = rows.reduce((t, r) => t + r.pcs, 0), allCt = Math.round(rows.reduce((t, r) => t + r.ct, 0) * 100 + 1e-6) / 100;
  return (
    <div className="sheet mx-auto max-w-[190mm] bg-white p-4 text-[10pt] text-black">
      <div className="mb-3 flex items-center gap-3 border-b border-black pb-2">
        <Qr value={`PEARLBOX|${b.id}|${b.box_no}`} className="h-[22mm] w-[22mm] shrink-0" />
        <div className="flex-1"><div className="text-[16pt] font-black">{title(b)}</div>
          <div>{isPkt(b) ? `${tagOf(b) ? `${tagOf(b)} · ` : ''}${pieceWord(b)} · ${ct(inPkt(b)).toFixed(2)} ct` : `${rows.length} items (${nCh} CH + ${nPk} PK) · ${allPcs.toLocaleString('en-IN')} pcs · ${allCt.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ct`}{b.location ? ` · ${b.location}` : ''}</div>
          <div className="text-[8pt]">Printed {new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })} · scan the code for the latest list</div></div>
        <img src="/logo-mark.svg" alt="" width={653} height={847} className="h-[14mm] w-auto" />
      </div>
      {isPkt(b) ? <table className="w-full border-collapse text-left">
        <thead><tr className="border-b border-black">{['#', 'Piece', 'Batch', 'Weight ct', 'H mm'].map((h) => <th key={h} className="py-1 pr-2">{h}</th>)}</tr></thead>
        <tbody>{inPkt(b).map((i, k) => (
          <tr key={i.id} className="border-b border-slate-300">
            <td className="py-1 pr-2">{k + 1}</td><td className="py-1 pr-2 font-bold"><PeCode no={i.no} hint={{ machine: i.machine, run: i.run }} /></td><td className="pr-2">{i.run ?? ''}</td>
            <td className="pr-2">{i.weight != null ? Number(i.weight).toFixed(2) : ''}</td><td>{i.height != null ? Number(i.height).toFixed(2) : ''}</td></tr>))}
          <tr className="border-t-2 border-black font-bold"><td className="py-1" colSpan={3}>Total {pieceWord(b)}</td><td>{ct(inPkt(b)).toFixed(2)}</td><td /></tr></tbody>
      </table> : <table className="w-full border-collapse text-left">
        <thead><tr className="border-b border-black">{['#', 'Chocolate / packet', 'Machine', 'Run', 'Pcs', 'Weight ct', 'H mm', 'Colour'].map((h) => <th key={h} className="py-1 pr-2">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, k) => (
          <tr key={r.key} className="border-b border-slate-300">
            <td className="py-1 pr-2">{k + 1}</td><td className="py-1 pr-2 font-bold">{r.code}</td><td className="pr-2">{r.machine ?? ''}</td><td className="pr-2">{r.run ?? ''}</td>
            <td className="pr-2">{r.pcs || ''}</td><td className="pr-2">{r.ct.toFixed(2)}</td><td className="pr-2">{r.h != null ? r.h.toFixed(2) : ''}</td>
            <td>{r.color ?? ''}</td></tr>))}
          <tr className="border-t-2 border-black font-bold"><td className="py-1" colSpan={4}>Total {rows.length} items ({nCh} CH + {nPk} PK)</td><td>{allPcs.toLocaleString('en-IN')}</td>
            <td>{allCt.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td><td colSpan={2} /></tr></tbody>
      </table>}
    </div>);
}

function Boxes() {
  const sp = useSearchParams(); const router = useRouter();
  const { person, can, boot } = useSession(); const { laser } = useLaser(); const { gate, pinEl } = usePinGate();
  const { boxes, err, local } = useBoxes();
  const [adding, setAdding] = useState<string[]>([]); const [scan, setScan] = useState(''); const [msg, setMsg] = useState('');
  const [newBox, setNewBox] = useState<{ name: string; location: string; purpose: Purpose; auto: boolean } | null>(null);
  const [rules, setRules] = useState<{ name: string; purpose: Purpose; auto: boolean } | null>(null);
  const [blk, setBlk] = useState<Found[]>([]); const [busy, setBusy] = useState(false);
  const [newPkt, setNewPkt] = useState<{ code: string; name: string; location: string; found: Found[] | null; msg: string } | null>(null);
  const boxParam = sp.get('box'); const noParam = (sp.get('no') ?? '').toUpperCase().replace(/^BOX[^0-9]?/, 'BOX-').replace(/^PKT[^0-9]?/, 'PKT-'); const print = sp.get('print');
  const box = boxes?.find((b) => b.id === boxParam || (noParam && b.box_no === noParam)) ?? null;
  // the box's physical stock list (0135, owner 20-12-2026): print all its labels in Sr No. order
  const manifest = useManifest(box && box.purpose !== 'packet' ? box.id : null);
  // owner 20-12-2026: the owner only looks here (no new box / packet, no edits)
  const edit = can('stock.boxes') && !isOwner(person, boot);   // 0149: its own right; seeing stock is not changing boxes (viewer)
  const where = useMemo(() => new Map((boxes ?? []).flatMap((b) => b.items.map((i) => [i.id, b] as const))), [boxes]);
  // self-decoding packet codes PK · PE04-MAY01 · C1-B (0134 packet_codes); the PKT no. stays as the small serial
  const codes = usePacketCodes((boxes ?? []).filter(isPkt).map((b) => b.id));
  const pname = usePeNames((boxes ?? []).filter(isPkt).map((b) => b.box_no));
  const pktTitle = (b: Box) => (codes[b.id]?.machine || codes[b.id]?.run ? packetTitle(codes[b.id], b.box_no) : pname(b.box_no).code);
  const [pq, setPq] = useKept('boxes.pq', '');
  useEffect(() => { setAdding([]); setBlk([]); setMsg(''); setRules(null); }, [box?.id]);

  if (print && box) return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-6 pt-4">
      <style>{`@media print { header, nav, .no-print { display: none !important } html, body { margin: 0 !important; padding: 0 !important; background: #fff !important }
        .min-h-dvh { min-height: 0 !important } main { padding: 0 !important; margin: 0 !important } .label { border: none !important; border-radius: 0 !important }
        ${print === 'label' ? '@page { size: 50mm 30mm; margin: 0 } .label { height: 29mm !important }' : '@page { size: A4; margin: 10mm }'} }`}</style>
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-bold">{isPkt(box) ? 'Packet' : 'Box'} {print === 'label' ? 'label' : 'contents'} · {isPkt(box) ? pktTitle(box) : boxName(box)}</h1>
        <Button kind="ghost" onClick={() => router.replace(`/boxes?box=${box.id}`)}>Back</Button>
        <button onClick={() => void printDoc(print === 'label' ? { name: `${isPkt(box) ? 'Packet' : 'Box'} label ${box.box_no}`, w: 50, h: 30, pages: '.label' } : { name: `${isPkt(box) ? 'Packet' : 'Box'} ${box.box_no}`, w: 210, h: 297, margin: 10 })} className="h-12 rounded-xl bg-slate-900 px-5 font-semibold text-white">Print</button>
      </div>
      {print === 'label' && <p className="no-print mb-3 text-xs text-slate-500">Print dialog: paper 50 × 30 mm · margins None · scale 100%</p>}
      {print === 'label' ? <BoxLabel b={box} code={isPkt(box) ? pktTitle(box) : undefined} /> : <ContentsSheet b={box} packets={(boxes ?? []).filter((x) => x.in_box_id === box.id)} manifest={manifest} info={codes} />}
    </main>);

  // a scanned / typed chocolate (label QR, barcode, C1004 or CH_1004) → its id among the chocolates in stock
  const find = (raw: string) => {
    const v = fromShortCode(normalizeScan(raw)).toUpperCase(); const no = parseLabel(raw)?.no?.toUpperCase();
    return laser?.chocolates.find((c) => c[0] === v.toLowerCase() || c[1] === v || c[2] === v || (c[9] ?? '').toUpperCase() === v || (!!no && c[1] === no));
  };
  const addCodes = (raw: string) => {
    const parts = /^PEARL/i.test(raw.trim()) ? [raw.trim()] : raw.split(/[\s,]+/).filter(Boolean); const miss: string[] = []; const ids: string[] = [];
    const misfit: string[] = [];
    for (const p of parts) { const c = find(p); if (!c) { miss.push(p); continue; }
      const why = box?.purpose === 'laser' && c[13] === false ? 'laser job already done' : box?.purpose === 'final' && !c[7] ? 'not final' : null;
      if (why) misfit.push(`${peShown(c[1], { machine: c[11], run: c[14] }).code} (${why})`); else ids.push(c[0]); }
    setAdding((a) => [...a, ...ids.filter((id) => !a.includes(id) && !box?.items.some((i) => i.id === id))]);
    setMsg([miss.length && `Not in stock (or already issued): ${miss.join(', ')}`, misfit.length && `Does not fit this box: ${misfit.join(', ')}`].filter(Boolean).join(' · ')); setScan('');
  };
  const chocOf = (id: string) => laser?.chocolates.find((c) => c[0] === id);
  const itemOf = (id: string): Item => { const c = chocOf(id); return { id, no: c?.[1] ?? id, code: c?.[9] ?? null, weight: c?.[3] ?? null, pcs: null, height: c?.[6] ?? null, color: null, run: null, machine: c?.[11] ?? null, ended: c?.[10] ?? null }; };

  const save = () => box && person && adding.length && gate(`Put ${adding.length} chocolate${adding.length === 1 ? '' : 's'} in ${box.box_no}`, async () => {
    await act('box.put', { box_id: box.id, chocolate_ids: adding }, person.id);
    const moved = new Set(adding);
    local((bs) => bs.map((b) => (b.id === box.id ? { ...b, items: [...b.items, ...adding.map((id) => b.items.find((i) => i.id === id) ?? where.get(id)?.items.find((i) => i.id === id) ?? itemOf(id))] }
      : { ...b, items: b.items.filter((i) => !moved.has(i.id)) })));
    setAdding([]);
  });
  const take = (i: Item) => box && person && gate(`Take ${peShown(i.no, i).code} out of ${box.box_no}`, async () => {
    await act('box.take', { chocolate_ids: [i.id] }, person.id);
    local((bs) => bs.map((b) => (b.id === box.id ? { ...b, items: b.items.filter((x) => x.id !== i.id) } : b)));
  });
  const create = () => newBox && person && gate('New box', async () => {
    const id = uuid(); await act('box.create', { box_id: id, name: newBox.name.trim() || null, location_id: newBox.location || null, purpose: newBox.purpose, auto_fill: newBox.auto }, person.id);
    local((bs) => [...bs, { id, box_no: 'BOX (no. on sync)', name: newBox.name.trim() || null, location: laser?.locations.find((l) => l.id === newBox.location)?.name ?? null, note: null, purpose: newBox.purpose, auto_fill: newBox.auto, items: [] }]);
    setNewBox(null); router.replace(`/boxes?box=${id}`);
  });

  const saveRules = () => box && rules && person && gate(`Box rules · ${box.box_no}`, async () => {
    await act('box.edit', { box_id: box.id, name: rules.name.trim() || null, purpose: rules.purpose, auto_fill: rules.auto }, person.id);
    local((bs) => bs.map((b) => (b.id === box.id ? { ...b, name: rules.name.trim() || null, purpose: rules.purpose, auto_fill: rules.auto } : b))); setRules(null);
  });
  const p = PURPOSE[box?.purpose ?? 'any'];
  const groups: [string, Item[]][] = box?.purpose === 'laser'
    ? [['Cycle ended · waiting for laser (intermediate)', box.items.filter((i) => !i.final).sort(byMachine)], ['Final · waiting for seed removal', box.items.filter((i) => i.final).sort(byMachine)]]
    : [['', [...(box?.items ?? [])].sort(byMachine)]];
  const machines = (xs: Item[]) => [...new Set(xs.map((i) => i.machine ?? 'No machine'))].map((m) => [m, xs.filter((i) => (i.machine ?? 'No machine') === m)] as const);
  const serial = new Map(groups.flatMap(([, xs]) => xs).map((i, k) => [i.id, k + 1]));
  const itemRow = (i: Item) => (
    <Row key={i.id} href={`/piece?q=${encodeURIComponent(i.no)}`} tone={i.misfit ? 'red' : undefined}
      lead={<span className="w-7 shrink-0 text-right text-sm font-semibold tabular-nums text-slate-500" aria-label="Serial number">{serial.get(i.id)}.</span>}
      title={<><PeCode no={i.no} hint={{ machine: i.machine, run: i.run }} />{i.weight != null ? ` · ${Number(i.weight).toFixed(2)} ct` : ''}</>}
      sub={[i.misfit && `⚠ does not fit: ${i.misfit}`, i.run, i.pcs != null && `${i.pcs} pcs`, i.color && i.color !== 'WHITE' && i.color].filter(Boolean).join(' · ')}
      right={edit ? <button className="h-10 px-2 text-sm font-semibold text-slate-600 underline" onClick={(e) => { e.preventDefault(); e.stopPropagation(); take(i); }}>Take out</button> : undefined} />);

  // ── packets: blocks only ──
  const addBlocks = async (raw: string) => {
    if (!raw.trim()) return; setBusy(true); const r = await findBlocks(raw); setBusy(false); setScan('');
    if (!r) { setMsg('Could not look that up. Check the internet and try again.'); return; }
    const ok = r.blocks.filter((f) => f.in_lab && !box?.items.some((i) => i.id === f.id)); const away = r.blocks.filter((f) => !f.in_lab);
    setBlk((a) => [...a, ...ok.filter((f) => !a.some((x) => x.id === f.id))]);
    setMsg([r.missing.length && `Not found: ${r.missing.join(', ')}`, away.length && `Not in the lab: ${away.map((f) => `${f.no} (${f.status.replace(/_/g, ' ')})`).join(', ')}`].filter(Boolean).join(' · '));
  };
  const putBlocks = () => box && person && blk.length && gate(`Put ${blk.length} block${blk.length === 1 ? '' : 's'} in ${box.box_no}`, async () => {
    await act('box.put', { box_id: box.id, block_ids: blk.map((f) => f.id) }, person.id);
    const moved = new Set(blk.map((f) => f.id));
    local((bs) => bs.map((b) => (b.id === box.id ? { ...b, items: [...b.items, ...blk.map(foundItem)] } : { ...b, items: b.items.filter((i) => !moved.has(i.id)) })));
    setBlk([]);
  });
  const takeBlock = (i: Item) => box && person && gate(`Take ${peShown(i.no, i).code} out of ${box.box_no}`, async () => {
    await act('box.take', { block_ids: [i.id] }, person.id);
    local((bs) => bs.map((b) => (b.id === box.id ? { ...b, items: b.items.filter((x) => x.id !== i.id) } : b)));
  });
  const lookPkt = async () => {
    if (!newPkt?.code.trim()) return; setBusy(true); const r = await findBlocks(newPkt.code); setBusy(false);
    if (!r) { setNewPkt({ ...newPkt, msg: 'Could not look that up. Check the internet and try again.' }); return; }
    const ok = r.blocks.filter((f) => f.in_lab);
    setNewPkt({ ...newPkt, found: ok, name: newPkt.name || [ok[0]?.run, newPkt.code.trim().toUpperCase()].filter(Boolean).join(' · '),
      msg: [r.missing.length && `Not found: ${r.missing.join(', ')}`, r.blocks.length > ok.length && `${r.blocks.length - ok.length} not in the lab (left out)`,
        ok.some((f) => f.box_no) && `already in a packet: ${ok.filter((f) => f.box_no).map((f) => `${f.no} (${f.box_no})`).join(', ')} – will move`].filter(Boolean).join(' · ') });
  };
  const keepIn = (inBox: string) => box && person && gate(inBox ? `Keep ${box.box_no} in ${boxes?.find((x) => x.id === inBox)?.box_no ?? 'box'}` : `${box.box_no} not in a box`, async () => {
    await act('box.edit', { box_id: box.id, in_box_id: inBox || null }, person.id);
    local((bs) => bs.map((b) => (b.id === box.id ? { ...b, in_box_id: inBox || null, in_box_no: bs.find((x) => x.id === inBox)?.box_no ?? null } : b)));
  });
  const makePkt = () => newPkt && person && gate('New packet', async () => {
    const id = uuid(); const found = newPkt.found ?? [];
    await act('box.create', { box_id: id, name: newPkt.name.trim() || null, location_id: newPkt.location || null, purpose: 'packet', block_ids: found.map((f) => f.id) }, person.id);
    const moved = new Set(found.map((f) => f.id));
    local((bs) => [...bs.map((b) => ({ ...b, items: b.items.filter((i) => !moved.has(i.id)) })), { id, box_no: 'PKT (no. on sync)', name: newPkt.name.trim() || null,
      location: laser?.locations.find((l) => l.id === newPkt.location)?.name ?? null, note: null, purpose: 'packet', auto_fill: false, items: found.map(foundItem) }]);
    setNewPkt(null); router.replace(`/boxes?box=${id}`);
  });

  if (box && isPkt(box)) return (
    <Page back title={pktTitle(box)} sub={[box.location ?? 'Packet of pieces', box.name, pktTitle(box) !== box.box_no ? box.box_no : null].filter(Boolean).join(' · ')}>
      <div className="grid grid-cols-3 gap-2 text-center" aria-label="Packet totals">
        {([['Pieces', String(inPkt(box).length)], ['Total ct', ct(inPkt(box)).toFixed(2)], ['Avg ct', inPkt(box).length ? (ct(inPkt(box)) / inPkt(box).length).toFixed(2) : '–']] as const).map(([k, v]) => (
          <div key={k} className="surface rounded-2xl p-2"><div className="text-xl font-bold tabular-nums">{v}</div><div className="text-xs text-slate-500">{k}</div></div>))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button kind="secondary" full onClick={() => router.push(`/boxes?box=${box.id}&print=label`)}>Print packet label</Button>
        <Button kind="secondary" full onClick={() => router.push(`/boxes?box=${box.id}&print=list`)}>Print contents list</Button>
        {inPkt(box).length > 0 && <div className="col-span-2"><Button kind="secondary" full onClick={() => router.push(`/labels?pkt=${box.id}`)}>Print the {inPkt(box).length} {box.seeds?.length ? 'piece' : 'block'} labels</Button></div>}
      </div>
      <label className="surface flex items-center gap-3 rounded-2xl p-3"><span className="shrink-0 font-semibold">Kept in</span>
        <select className={input} value={box.in_box_id ?? ''} disabled={!edit} onChange={(e) => keepIn(e.target.value)} aria-label="Box the packet is kept in">
          <option value="">Not in a box</option>{(boxes ?? []).filter((x) => !isPkt(x)).map((x) => <option key={x.id} value={x.id}>{title(x)}</option>)}</select></label>
      <p className="rounded-2xl bg-sky-50 p-3 text-sm text-sky-950">Plastic packet of separated blocks. A block leaves the packet by itself when it is issued (laser, polish, owner) or its batch goes back into a machine.</p>
      {edit && <section className="surface space-y-2 rounded-2xl p-4" aria-label="Put blocks in this packet">
        <h2 className="font-semibold">Put blocks in this packet</h2>
        <form onSubmit={(e) => { e.preventDefault(); void addBlocks(scan); }} className="flex gap-2">
          <input className={input} value={scan} onChange={(e) => setScan(e.target.value)} aria-label="Scan or type block" placeholder="Scan block label, or B22408, C1073 …" autoFocus />
          <Button type="submit" disabled={busy}>Add</Button></form>
        {msg && <p role="alert" className="text-sm text-amber-800">{msg}</p>}
        {blk.length > 0 && <>
          <List>{blk.map((f) => <Row key={f.id} chevron={false} title={<><PeCode no={f.no} hint={{ run: f.run }} />{f.weight != null ? ` · ${Number(f.weight).toFixed(2)} ct` : ''}</>}
            sub={[f.height != null && `H ${Number(f.height).toFixed(2)} mm`, f.run, f.box_no && `now in ${f.box_no}: will move here`].filter(Boolean).join(' · ')}
            right={<button className="h-10 px-3 text-sm font-semibold text-red-700" onClick={() => setBlk((a) => a.filter((x) => x.id !== f.id))}>Remove</button>} />)}</List>
          <Button big full onClick={putBlocks}>Put {blk.length} in {pktTitle(box)} · sign with PIN</Button></>}
      </section>}
      {inPkt(box).length === 0 ? <Empty>Packet is empty.</Empty> : <List>{inPkt(box).map((i, k) => (
        <Row key={i.id} href={`/piece?q=${encodeURIComponent(i.no)}`}
          lead={<span className="w-7 shrink-0 text-right text-sm font-semibold tabular-nums text-slate-500" aria-label="Serial number">{k + 1}.</span>}
          title={<><PeCode no={i.no} hint={{ machine: i.machine, run: i.run }} /> · {i.weight != null ? `${Number(i.weight).toFixed(2)} ct` : 'not weighed'}</>}
          sub={[i.height != null && `H ${Number(i.height).toFixed(2)} mm`, i.run].filter(Boolean).join(' · ')}
          right={edit && i.type !== 'seed' ? <button className="h-10 px-2 text-sm font-semibold text-slate-600 underline" onClick={(e) => { e.preventDefault(); e.stopPropagation(); takeBlock(i); }}>Take out</button> : undefined} />))}</List>}
      {pinEl}
    </Page>);

  if (box) return (
    <Page back title={title(box)} sub={box.location ?? undefined}>
      {(boxes ?? []).some((x) => x.in_box_id === box.id) && <section aria-label="Packets in this box">
        <h2 className="mb-2 text-[15px] font-semibold text-slate-700">Packets in this box</h2>
        <List>{(boxes ?? []).filter((x) => x.in_box_id === box.id).map((x) => <Row key={x.id} href={`/boxes?box=${x.id}`} title={pktTitle(x)} sub={[tagOf(x), `${inPkt(x).length} pcs · ${ct(inPkt(x)).toFixed(2)} ct`].filter(Boolean).join(' · ')} />)}</List></section>}
      <div className="grid grid-cols-3 gap-2 text-center" aria-label="Box totals">
        {(() => { const pk = (boxes ?? []).filter((x) => x.in_box_id === box.id); const pkItems = pk.flatMap((x) => x.items); // owner 20-12-2026: totals include the packets in the box
          return ([[pk.length ? 'Chocolates + packets' : 'Chocolates', pk.length ? `${box.items.length} CH + ${pk.length} PK` : String(box.items.length)], ['Pieces', String(pcsOf(box.items) + pkItems.length)], ['Total ct', (ct(box.items) + ct(pkItems)).toFixed(2)]] as const); })().map(([k, v]) => (
          <div key={k} className="surface rounded-2xl p-2"><div className="text-xl font-bold tabular-nums">{v}</div><div className="text-xs text-slate-500">{k}</div></div>))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button kind="secondary" full onClick={() => router.push(`/boxes?box=${box.id}&print=label`)}>Print box label</Button>
        <Button kind="secondary" full onClick={() => router.push(`/boxes?box=${box.id}&print=list`)}>Print contents list</Button>
        {!!manifest?.length && <div className="col-span-2"><Button full onClick={() => router.push(`/boxlabels?box=${box.id}&no=${encodeURIComponent(box.box_no)}`)}>Print all labels in {boxName(box)} · {manifest.length}</Button></div>}
      </div>
      <section className="rounded-2xl bg-sky-50 p-3 text-sm text-sky-950" aria-label="Box rule">
        <div className="flex items-center justify-between gap-2"><b>{p.label}</b>{edit && !rules && <button className="text-sm font-semibold text-sky-700 underline" onClick={() => setRules({ name: box.name ?? '', purpose: box.purpose ?? 'any', auto: !!box.auto_fill })}>Change rules</button>}</div>
        <p>{p.rule}.</p>
        <p className="mt-1 text-xs">{box.auto_fill ? 'New chocolates go in by themselves when a cycle ends (or old stock is added).' : 'Chocolates go in when scanned here.'} Issued to the laser → out of the box; a cancelled laser job puts it back.</p>
        {rules && <div className="mt-2 space-y-2">
          <input className={input} value={rules.name} onChange={(e) => setRules({ ...rules, name: e.target.value })} aria-label="Box name" placeholder="Box name" />
          <select className={input} value={rules.purpose} onChange={(e) => setRules({ ...rules, purpose: e.target.value as Purpose })} aria-label="What goes in this box">
            {BOX_KINDS.map((k) => <option key={k} value={k}>{PURPOSE[k].label}</option>)}</select>
          <label className="flex min-h-12 items-center gap-3"><input type="checkbox" className="h-5 w-5" checked={rules.auto} onChange={(e) => setRules({ ...rules, auto: e.target.checked })} aria-label="Fill by itself" />
            <span>New chocolates go in by themselves</span></label>
          <div className="grid grid-cols-2 gap-2"><Button kind="ghost" full onClick={() => setRules(null)}>Cancel</Button><Button full onClick={saveRules}>Save · sign with PIN</Button></div>
        </div>}
      </section>
      {edit && <section className="surface space-y-2 rounded-2xl p-4" aria-label="Put chocolates in this box">
        <h2 className="font-semibold">Put chocolates in this box</h2>
        <form onSubmit={(e) => { e.preventDefault(); if (scan.trim()) addCodes(scan); }} className="flex gap-2">
          <input className={input} value={scan} onChange={(e) => setScan(e.target.value)} aria-label="Scan or type chocolate" placeholder="Scan label or type C1004, C1005 …" autoFocus />
          <Button type="submit">Add</Button></form>
        {msg && <p role="alert" className="text-sm text-amber-800">{msg}</p>}
        {adding.length > 0 && <>
          <List>{adding.map((id) => { const c = chocOf(id); const from = where.get(id);
            return <Row key={id} chevron={false} title={<><PeCode no={c?.[1] ?? id} hint={{ machine: c?.[11], run: c?.[14] }} />{c?.[3] != null ? ` · ${Number(c[3]).toFixed(2)} ct` : ''}</>} sub={from ? `now in ${from.box_no}: will move here` : c?.[11] ?? ''}
              right={<button className="h-10 px-3 text-sm font-semibold text-red-700" onClick={() => setAdding((a) => a.filter((x) => x !== id))}>Remove</button>} />; })}</List>
          <Button big full onClick={save}>Put {adding.length} in {boxName(box)} · sign with PIN</Button></>}
      </section>}
      {box.items.length === 0 ? <Empty>Box is empty.</Empty> : groups.filter(([, xs]) => xs.length).map(([h, xs]) => (
        <section key={h || 'all'} aria-label={h || 'In this box'}>
          {h && <h2 className="mb-2 text-[15px] font-semibold text-slate-700">{h} ({xs.length} · {ct(xs).toFixed(2)} ct)</h2>}
          <div className="space-y-2">{machines(xs).map(([m, ms]) => (
            <div key={m} aria-label={`Machine ${m}`}>
              <div className="flex justify-between px-1 pb-1 text-sm font-semibold text-slate-700"><span>{m}</span><span className="tabular-nums">{ms.length} · {ct(ms).toFixed(2)} ct</span></div>
              <List>{ms.map(itemRow)}</List></div>))}</div></section>))}
      {pinEl}
    </Page>);

  return (
    <Page back title="Boxes & packets" sub="Where the chocolates and separated blocks are kept">
      {err && <p role="alert" className="text-sm text-amber-800">{err}</p>}
      {noParam && boxes && !box && <p role="alert" className="text-sm text-amber-800">{noParam} not found.</p>}
      {edit && (newBox ? (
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
        </section>) : <Button full onClick={() => setNewBox({ name: '', purpose: 'any', auto: false, location: laser?.locations.find((l) => /laser/i.test(l.name))?.id ?? '' })}>+ New box</Button>)}
      {boxes && boxes.filter((b) => !isPkt(b)).length === 0 && <Empty>No boxes yet.</Empty>}
      {boxes && boxes.some((b) => !isPkt(b)) && <List>{boxes.filter((b) => !isPkt(b)).map((b) => (
        <Row key={b.id} href={`/boxes?box=${b.id}`} title={title(b)} sub={`${PURPOSE[b.purpose ?? 'any'].label}${b.auto_fill ? ' (fills by itself)' : ''} · ${b.items.length} chocolate${b.items.length === 1 ? '' : 's'} · ${ct(b.items).toFixed(2)} ct${b.location ? ` · ${b.location}` : ''}`} />))}</List>}
      <h2 className="mt-2 text-[15px] font-semibold text-slate-700">Packets · blocks separated from a chocolate</h2>
      {edit && (newPkt ? (
        <section className="surface space-y-2 rounded-2xl p-4" aria-label="New packet">
          <form onSubmit={(e) => { e.preventDefault(); void lookPkt(); }} className="flex gap-2">
            <input className={input} value={newPkt.code} onChange={(e) => setNewPkt({ ...newPkt, code: e.target.value, found: null })} aria-label="Chocolate, batch or blocks" placeholder="Chocolate (C1073), batch or blocks" autoFocus />
            <Button type="submit" disabled={busy}>Find</Button></form>
          {newPkt.msg && <p role="alert" className="text-sm text-amber-800">{newPkt.msg}</p>}
          {newPkt.found && (newPkt.found.length ? <List>{newPkt.found.map((f) => <Row key={f.id} chevron={false} title={`${f.no}${f.weight != null ? ` · ${Number(f.weight).toFixed(2)} ct` : ' · not weighed'}`}
            sub={[f.height != null && `H ${Number(f.height).toFixed(2)} mm`, f.run].filter(Boolean).join(' · ')}
            right={<button className="h-10 px-3 text-sm font-semibold text-red-700" onClick={() => setNewPkt({ ...newPkt, found: newPkt.found!.filter((x) => x.id !== f.id) })}>Remove</button>} />)}</List>
            : <p className="text-sm text-slate-600">No blocks in the lab for that. You can still make an empty packet and scan blocks into it.</p>)}
          <input className={input} value={newPkt.name} onChange={(e) => setNewPkt({ ...newPkt, name: e.target.value })} aria-label="Packet name" placeholder="Name (e.g. PE04 MAY01-26 · C1073)" />
          <select className={input} value={newPkt.location} onChange={(e) => setNewPkt({ ...newPkt, location: e.target.value })} aria-label="Where is the packet">
            <option value="">Where is the packet…</option>{(laser?.locations ?? []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          <div className="grid grid-cols-2 gap-2"><Button kind="ghost" full onClick={() => setNewPkt(null)}>Cancel</Button>
            <Button full onClick={makePkt}>{newPkt.found?.length ? `Make packet of ${newPkt.found.length}` : 'Make packet'} · sign with PIN</Button></div>
        </section>) : <Button kind="secondary" full onClick={() => setNewPkt({ code: '', name: '', location: '', found: null, msg: '' })}>+ New packet</Button>)}
      {boxes && boxes.some(isPkt) && <input className={input} value={pq} onChange={(e) => setPq(e.target.value)} aria-label="Search packets" placeholder="Search: PK, PKT-1, PE04 MAY01-26, C1073, B22408 …" />}
      {/* title = the self-decoding code; custody / job info (e.g. the name LJ/0043 · Paresh) on the line under it, never in the title */}
      {boxes && boxes.some(isPkt) && <List>{boxes.filter(isPkt).filter((b) => pq.trim().length < 2 || packetMatch(pq, codes[b.id], b.box_no, inPkt(b).flatMap((i) => [i.no, i.code])))
        .map((b) => (
        <Row key={b.id} href={`/boxes?box=${b.id}`} title={pktTitle(b)} sub={[`${inPkt(b).length} pcs · ${ct(inPkt(b)).toFixed(2)} ct`, b.in_box_no ? `in ${b.in_box_no}` : null, b.location, b.name,
          pktTitle(b) !== b.box_no ? b.box_no : null].filter(Boolean).join(' · ')} />))}</List>}
      {pinEl}
    </Page>);
}

export default function BoxesPage() { return <Suspense><Boxes /></Suspense>; }
