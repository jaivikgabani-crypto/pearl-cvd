// What is inside a storage box or a packet (owner 25-12-2026): totals over chocolates AND packets, one list by machine number, and the search
// inside it. Pure rules, drawn by components/boxes/.
import type { PieceState } from './boxRole';
import { avgOf, type Ct, ctStats, ctText, type Stats, weigh, type Weighed } from './facts';
import { type HoldTag, packetHoldTag } from './hold';
import { numMatch } from './numMatch';
import { type BoxRole, piecesOnly } from './boxRole';
import type { PacketInfo } from './packets';
import { nameMatch } from './batchName';
import { normCode, originMachine, type PeInfo, sizeKey, splitShortcut } from './peCode';
import { readPe, sameRun } from './scanResolve';

export type Item = { id: string; type?: 'block' | 'seed'; cell?: number | null; no: string; code: string | null; weight: number | null; pcs: number | null; height: number | null; color: string | null; status?: string | null; run: string | null; machine: string | null; ended: string | null; final?: boolean; misfit?: string | null; /** for the box rules (0190) */ state?: PieceState | null; /** OK / REJECT while it is on hold (0164) */ hold?: HoldTag | null; length?: number | null; width?: number | null; /** weighed together with others (0178) */ lot?: Weighed['lot']; /** 'in_batch', but its batch waits between cycles: it lies in its box (lib/boxBoard.ts) */ between?: boolean };
export type Purpose = 'laser' | 'final' | 'any' | 'packet';
export type Box = { id: string; box_no: string; name: string | null; location: string | null; location_id?: string | null; note: string | null; purpose?: Purpose; /** what a vault box is for (0180) */ role?: BoxRole | null; /** the last signed Physical Check (0190) */ last_check?: { at: string; by: string | null; matched: number; missing: number; unexpected: number } | null; auto_fill?: boolean; in_box_id?: string | null; in_box_no?: string | null; created_at?: string | null; items: Item[]; /** seeds kept in a packet with its blocks (0163) */ seeds?: Item[] };

export const isPkt = (b: Box | null | undefined) => b?.purpose === 'packet';
/** everything in a packet: its blocks, then the seeds kept with them (owner 24-12-2026) */
export const inPkt = (b: Box) => [...b.items, ...(b.seeds ?? [])];
const s = (n: number, one: string) => `${n.toLocaleString('en-IN')} ${one}${n === 1 ? '' : 's'}`;
/** "43 blocks + 2 seeds" */
export const words = (blocks: number, seeds: number) => [blocks || !seeds ? s(blocks, 'block') : null, seeds ? s(seeds, 'seed') : null].filter(Boolean).join(' + ');
export const pieceWord = (b: Box) => words(b.items.length, b.seeds?.length ?? 0);

/** REJECT / OK: its held pieces, else its name */
export const tagOf = (b: Box) => packetHoldTag(b.name, inPkt(b).map((i) => i.hold));

/** the packets kept in a box */
export const packetsOf = (boxes: Box[], id: string) => boxes.filter((x) => isPkt(x) && x.in_box_id === id);
/** packets in no box (or in one that is not on the board any more) */
export const loosePackets = (boxes: Box[]) => { const ids = new Set(boxes.filter((b) => !isPkt(b)).map((b) => b.id)); return boxes.filter((b) => isPkt(b) && !(b.in_box_id && ids.has(b.in_box_id))); };

const whole = (i: Item) => !i.type;
export interface BoxTotals { ch: number; pk: number; /** blocks and seeds lying in the box without a packet */ loose: number; blocks: number; seeds: number; /** pieces inside the chocolates, blocks and seeds */ pcs: number; ct: Ct }
/** chocolates and packets together: the box list, the figures on top of a box */
export function boxTotals(b: Box, packets: Box[]): BoxTotals {
  const chocs = b.items.filter(whole), loose = inPkt(b).filter((i) => !whole(i)), kept = [...loose, ...packets.flatMap(inPkt)]; const seeds = kept.filter((i) => i.type === 'seed').length;
  return { ch: chocs.length, pk: packets.length, loose: loose.length, blocks: kept.length - seeds, seeds, pcs: chocs.reduce((t, i) => t + (i.pcs ?? 0), 0) + kept.length, ct: weigh([...chocs, ...kept]) };
}
const pieces = (n: number) => `${n.toLocaleString('en-IN')} pcs`;
/** "12 chocolates + 3 packets · 402 pcs · 1,204.50 ct"; a pieces-only box says its blocks and seeds */
export function totalsText(b: Box, t: BoxTotals): string {
  if (!t.ch && !t.pk && !t.loose) return 'Empty';
  const kept = [t.pk ? s(t.pk, 'packet') : null, t.loose ? `${s(t.loose, 'piece')} in no packet` : null];
  return (piecesOnly(b) ? [...kept.filter(Boolean), t.ch ? s(t.ch, 'chocolate') : null, words(t.blocks, t.seeds), ctText(t.ct)]
    : [[t.ch ? s(t.ch, 'chocolate') : null, ...kept].filter(Boolean).join(' + '), pieces(t.pcs), ctText(t.ct)]).filter(Boolean).join(' · ');
}

// ── the pieces of a lot in words ──
const SIZE = { '08x08': '8×8', '10x10': '10×10', '20x20': '20×20' } as const;
const n1 = (v: number) => String(Math.round(v * 10) / 10);
/** 10.1 × 9.8 → "10×10"; a size of its own stays as measured */
export function sizeText(l?: number | null, w?: number | null): string | null {
  const k = sizeKey(l, w); return !k ? null : k === 'other' ? `${n1(Number(l))}×${n1(Number(w))}` : SIZE[k];
}
/** ["10×10 mm"], ["10×10 mm: 7", "20×20 mm: 2"], or "4 sizes" */
function tally(v: (string | null | undefined)[], unit: string, many: string): string[] {
  const m = new Map<string, number>(); for (const x of v) if (x) m.set(x, (m.get(x) ?? 0) + 1); const all = [...m].sort((a, b) => b[1] - a[1]);
  return !all.length ? [] : all.length > 3 ? [`${all.length} ${many}`] : all.length === 1 ? [`${all[0][0]}${unit}`] : all.map(([k, n]) => `${k}${unit}: ${n}`);
}
/** one height, or "1.20–1.45" when the pieces differ */
export function heightText(items: Pick<Item, 'height'>[]): string | null {
  const h = items.map((i) => Number(i.height)).filter((x) => x > 0); if (!h.length) return null;
  const lo = Math.min(...h).toFixed(2), hi = Math.max(...h).toFixed(2); return lo === hi ? lo : `${lo}–${hi}`;
}

export interface BoxLot { id: string; kind: 'CH' | 'PK' | 'B' | 'SR'; no: string; machine: string | null; run: string | null; stats: Stats; chips: string[]; item?: Item; packet?: Box; /** the numbers and names a search finds it by, its code apart */ texts: (string | null | undefined)[]; /** its pieces */ parts: Item[] }
/** `size`: length × width of a chocolate, from the laser board (box_board does not carry it) */
export function boxLots(b: Box, packets: Box[], info: Record<string, PacketInfo>, size?: (id: string) => [number | null, number | null] | null): BoxLot[] {
  const lots: BoxLot[] = inPkt(b).map((i): BoxLot => {
    const [l, w] = [i.length ?? size?.(i.id)?.[0] ?? null, i.width ?? size?.(i.id)?.[1] ?? null]; const sz = sizeText(l, w);
    return { id: i.id, kind: i.type === 'seed' ? 'SR' : i.type ? 'B' : 'CH', no: i.no, machine: originMachine(i.machine, i.run), run: i.run, item: i, parts: [i], texts: [i.no, i.code, i.machine, i.run],
      stats: { pcs: i.type ? 1 : i.pcs, h: i.height, ...ctStats([i]) }, chips: [i.final ? 'Final' : null, sz ? `${sz} mm` : null, i.color].filter((x): x is string => !!x) };
  });
  for (const p of packets) {
    const all = inPkt(p), one = all.find((i) => i.machine || i.run), c = info[p.id]; const machine = c?.machine ?? one?.machine ?? null, run = c?.run ?? one?.run ?? null; const range = heightText(all);
    lots.push({ id: p.id, kind: 'PK', no: p.box_no, machine: originMachine(machine, run), run, packet: p, parts: all, texts: [p.box_no, p.name, c?.chocolate, machine, run, ...all.flatMap((i) => [i.machine, i.run])],
      stats: { pcs: all.length, h: avgOf(all.map((i) => i.height)), ...ctStats(all), range: range?.includes('–') ? range : null },
      chips: [pieceWord(p), ...tally(all.map((i) => sizeText(i.length, i.width)), ' mm', 'sizes'), ...tally(all.map((i) => i.color), '', 'colours')] });
  }
  return lots.sort(byMachine);
}
const cmp = (a: string | null | undefined, b: string | null | undefined) => (a ?? '~').localeCompare(b ?? '~', undefined, { numeric: true });
const KIND = { CH: 0, PK: 1, B: 2, SR: 3 };
/** PE01 … PE30, then what has no machine; on one machine by run, chocolates first (owner 25-12-2026: chocolates and packets in one list) */
export const byMachine = (a: BoxLot, b: BoxLot) => cmp(a.machine, b.machine) || cmp(a.run, b.run) || KIND[a.kind] - KIND[b.kind] || cmp(a.no, b.no);

// ── search ──
/** what the box rules look at (lib/boxRole mayHold): a whole chocolate, or the states of its pieces */
export const lotRule = (l: BoxLot | undefined) => (l?.kind === 'CH' ? { chocolate: true } : { states: l?.parts.map((i) => i.state) ?? [] });
export type LotFilter = 'all' | 'CH' | 'PK';
/** PK = everything already separated */
export const inLotFilter = (l: BoxLot, f: LotFilter) => f === 'all' || (l.kind === 'CH') === (f === 'CH');
/** "4.6", "4.6 mm", "1.2 ct", "200-250": a measure, never a part of a number like B22046 */
const measure = (q: string): 'mm' | 'ct' | 'any' | null => { const t = q.toLowerCase().replace(/\s/g, ''); const m = t.match(/^\d+(?:\.\d+)?(?:[-–]\d+(?:\.\d+)?)?(mm|cts?)?$/);
  return !m ? null : m[1] === 'mm' ? 'mm' : m[1] ? 'ct' : /[.\-–]/.test(t) ? 'any' : null; };
const has = (q: string, texts: (string | null | undefined)[]) => { const n = normCode(q); return !!n && texts.some((t) => !!t && normCode(t).includes(n)); };
const PACKET_NO = /^(?:pkt|packet)[\s-]*0*(\d+(?:-[a-z]{1,2})?)$/i;

type Named = { code: string; info: PeInfo | null };
/** one piece: its code, B22408, its machine / run, size, height or carat. `name`: its Pearl Exim code (peShown) */
export function pieceMatch(q0: string, i: Item, name: Named): boolean {
  const q = q0.trim(); if (!q) return true; const m = measure(q), n = q.replace('–', '-');
  if (m) return (m !== 'mm' && numMatch(n, weigh([i]).ct)) || (m !== 'ct' && numMatch(n, i.height, i.length, i.width));
  const machine = name.info?.machine ?? i.machine, run = name.info?.run ?? i.run; const pe = readPe(q);
  // a chocolate's or packet's code finds the pieces of that batch
  if (pe) { if (pe.kind && pe.kind !== 'CH' && pe.kind !== 'PK' && (pe.kind === 'SR') !== (i.type === 'seed')) return false;
    return sameRun(pe, machine, run) && (pe.cell == null || (name.info?.cell ?? i.cell ?? null) === pe.cell) && (!pe.child || name.info?.child === pe.child); }
  const texts = [name.code, i.no, i.code]; if (has(q, texts) || (/^\d+$/.test(q) && numMatch(q, i.weight, i.height))) return true;
  if (/^(ok|reject)$/i.test(q)) return i.hold?.toLowerCase() === q.toLowerCase();
  const { tag, rest } = splitShortcut(q); if (tag) return tag === 'b' && i.type !== 'seed' && (!rest || nameMatch(rest, machine, run));
  return nameMatch(q, name.code, machine, run, i.color, i.type === 'seed' ? 'seed' : 'block');
}
/** one lot of a box: its code, PKT-21, machine / run, carat (the lot's), height (any of its pieces'), or a piece in it (B22408, B · PE04-DEC01 · 07) */
export function lotMatch(q0: string, l: BoxLot, name: (no: string, i?: Item) => Named): boolean {
  const q = q0.trim(); if (!q) return true; const m = measure(q), n = q.replace('–', '-');
  if (m) return (m !== 'mm' && numMatch(n, l.stats.ct)) || (m !== 'ct' && numMatch(n, l.stats.h, ...l.parts.map((i) => i.height)));
  const pn = q.match(PACKET_NO); if (pn) return l.kind === 'PK' && new RegExp(`^PKT-0*${pn[1]}$`, 'i').test(l.no);
  const own = name(l.no, l.item); const machine = own.info?.machine ?? l.machine, run = own.info?.run ?? l.run; const pe = readPe(q);
  if (pe) {
    if (pe.kind === 'CH' || pe.kind === 'PK') return l.kind === pe.kind && sameRun(pe, machine, run) && (pe.cycle == null || own.info?.cycle == null || own.info.cycle === pe.cycle);
    if (pe.kind || pe.cell != null) return l.kind !== 'CH' && l.parts.some((i) => pieceMatch(q, i, name(i.no, i)));
    return sameRun(pe, machine, run) || l.parts.some((i) => sameRun(pe, i.machine, i.run));
  }
  const { tag, rest } = splitShortcut(q);
  if (tag === 'ch' || tag === 'pk') return (l.kind === 'CH') === (tag === 'ch') && (!rest || lotMatch(rest, l, name));
  if (has(q, [own.code, l.no, ...l.texts]) || (/^\d+$/.test(q) && numMatch(q, l.stats.ct))) return true;
  // a piece's own number finds its packet; short numbers would find half the box
  if (normCode(q).length >= 4 && l.packet && l.parts.some((i) => has(q, [i.no, i.code, name(i.no, i).code]))) return true;
  return !(tag && tag !== 'b' && !['hold', 'tr', 'mix'].includes(tag)) && nameMatch(q, own.code, ...l.texts);
}

// ── typed or scanned codes for "Put blocks in this packet" ──
/** one entry per code: "B · PE04-DEC01 · 07, B22408 C1073" → ["B · PE04-DEC01 · 07", "B22408", "C1073"]. A Pearl Exim code has spaces of its own */
export function splitCodes(raw: string): string[] {
  return raw.split(/[,;\n]+|\s+(?=(?:CH|PK|FIN|SR(?:08|10|20)?|B)\s*[·:]\s*[A-Z])/i).map((x) => x.trim()).filter(Boolean).flatMap((x) => (readPe(x) ? [x] : x.split(/\s+/)));
}
/** a Pearl Exim code the server has to look up first; one with a cell and no kind is a block */
export const peQuery = (code: string): string | null => { const pe = readPe(code); return !pe ? null : pe.kind == null && pe.cell != null ? `B · ${code}` : code; };
