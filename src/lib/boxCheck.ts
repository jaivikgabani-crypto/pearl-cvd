// Physical check of one vault box (28-12-2026, Admin and Owner): every chocolate and packet in it is scanned and held against what the app says
// is there. Matched = in the box here and scanned; Missing = in the box here, not scanned; Unexpected = scanned, but the app has it elsewhere.
// Pure rules (the screen is components/boxes/PhysicalCheck); the count stays on the phone, per box, until it is finished.
import { type Box, type BoxLot, inPkt, isPkt, type Item } from './boxView';
import { boxTitle } from './boxRole';
import { ctStats, ctText } from './facts';
import type { PacketInfo } from './packets';
import type { PeInfo } from './peCode';
import type { PeHint } from './peNames';
import { findScan, readScan, type ScanPacket, type ScanPiece } from './scanResolve';

export type Kind = 'chocolate' | 'packet' | 'block' | 'seed';
export const KIND_WORD: Record<Kind, string> = { chocolate: 'Chocolate', packet: 'Packet', block: 'Block', seed: 'Seed' };
export const lotKind = (l: Pick<BoxLot, 'kind'>): Kind => (l.kind === 'CH' ? 'chocolate' : l.kind === 'PK' ? 'packet' : l.kind === 'SR' ? 'seed' : 'block');
export const keyOf = (type: Kind, id: string) => `${type}:${id}`;

/** one physical thing: what it is and where the app has it now */
export interface Ref { key: string; type: Kind; id: string; /** its DB number */ no: string; /** the storage box it is in, through its packet too */ boxId: string | null; /** a piece inside a packet */ packetId: string | null; /** what its Pearl Exim code can be built from without the server */ hint?: PeHint; /** itself, or a packet's blocks and seeds */ items: Item[] }

const kindOf = (i: Item): Exclude<Kind, 'packet'> => (i.type === 'seed' ? 'seed' : i.type ? 'block' : 'chocolate');

/** everything the box board knows, ready for findScan */
export function boardIndex(boxes: Box[]) {
  const refs = new Map<string, Ref>(); const pieces: (ScanPiece & { key: string })[] = []; const packets: ScanPacket[] = [];
  const add = (i: Item, boxId: string | null, packetId: string | null) => {
    const type = kindOf(i); const key = keyOf(type, i.id);
    refs.set(key, { key, type, id: i.id, no: i.no, boxId, packetId, items: [i], hint: { machine: i.machine, run: i.run, cell: i.cell, size: i.length } }); pieces.push({ key, id: i.id, no: i.no, type, code: i.code, machine: i.machine, run: i.run });
  };
  const storage = new Set(boxes.filter((b) => !isPkt(b)).map((b) => b.id));
  for (const b of boxes) {
    if (!isPkt(b)) { inPkt(b).forEach((i) => add(i, b.id, null)); continue; }
    const boxId = b.in_box_id && storage.has(b.in_box_id) ? b.in_box_id : null; const key = keyOf('packet', b.id);
    refs.set(key, { key, type: 'packet', id: b.id, no: b.box_no, boxId, packetId: null, items: inPkt(b) });
    inPkt(b).forEach((i) => add(i, boxId, b.id));
  }
  return { boxes, refs, pieces, packets };
}
export type Index = ReturnType<typeof boardIndex>;
/** the packets with their codes (packet_codes), empty ones too: one may lie on the shelf */
export const indexPackets = (ix: Index, codes: Record<string, PacketInfo>): ScanPacket[] => ix.boxes.filter(isPkt).map((b) => { const c = codes[b.id], one = inPkt(b)[0];
  return { id: b.id, no: b.box_no, machine: c?.machine ?? one?.machine, now_machine: c?.now_machine, run: c?.run ?? one?.run, cycle: c?.cycle, split_seq: c?.split_seq, letter: c?.letter }; });

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
/** the figures under a row's name: pieces, ct, ct a piece, and the last cycle that ended. What is not known is left out, never a 0 (the ct is a
 *  total only when every piece has one; "≈" for a share of a lot weighed together) */
export function rowMeta(ref: Pick<Ref, 'type' | 'items'> | undefined): string[] {
  if (!ref) return [];
  const pcs = ref.type === 'packet' ? ref.items.length : ref.type === 'chocolate' ? ref.items[0]?.pcs ?? 0 : 1;
  const w = ctStats(ref.items); const ct = Number(w.ct); const about = !!w.about;
  const ended = ref.items.map((i) => i.ended).filter((x): x is string => !!x && !Number.isNaN(Date.parse(x))).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1);
  return [pcs > 0 ? `${pcs.toLocaleString('en-IN')} ${pcs === 1 ? 'pc' : 'pcs'}` : null, ct > 0 ? ctText({ ct, about, missing: 0 }) : null,
    ct > 0 && pcs > 0 ? `${about ? '≈ ' : ''}${(ct / pcs).toFixed(2)} ct/pc` : null, ended ? `Ended ${day(ended)}` : null].filter((x): x is string => !!x);
}

export type Match =
  | { kind: 'hit'; ref: Ref }
  | { kind: 'choose'; refs: Ref[] }
  | { kind: 'box'; boxId: string | null; no: string }
  | { kind: 'none'; code: string; raw: string };

/** what a scanned label names among everything in the boxes. A label that fits more than one thing is never picked by itself */
export function matchLabel(raw: string, ix: Index, codes: Record<string, PacketInfo>, info: (no: string) => PeInfo | null): Match {
  const scan = readScan(raw); const packets = indexPackets(ix, codes);
  const pkt = (no: string) => packets.find((p) => p.no.toUpperCase() === no);
  const hit = (key: string): Match | null => { const ref = ix.refs.get(key); return ref ? { kind: 'hit', ref } : null; };
  if (scan.box) {
    const { id, no } = scan.box;
    if (/^BOX/.test(no) || (id && ix.boxes.some((b) => b.id === id && !isPkt(b)))) return { kind: 'box', boxId: ix.boxes.find((b) => !isPkt(b) && (b.id === id || b.box_no.toUpperCase() === no))?.id ?? null, no };
    const p = id ? packets.find((x) => x.id === id) : pkt(no); return (p && hit(keyOf('packet', p.id))) || { kind: 'none', code: scan.said, raw };
  }
  // a packet's slip carries its own number beside the name: the number decides
  for (const k of scan.keys) { const p = pkt(k); if (p) return hit(keyOf('packet', p.id))!; }
  const found = findScan(scan, { pieces: ix.pieces, packets, info });
  const refs = found.hits.map((h) => ix.refs.get(h.t === 'packet' ? keyOf('packet', h.id) : (ix.pieces.find((p) => p.id === h.id)?.key ?? ''))).filter((r): r is Ref => !!r);
  if (found.sure && refs.length === 1) return { kind: 'hit', ref: refs[0] };
  return refs.length ? { kind: 'choose', refs } : { kind: 'none', code: scan.said, raw };
}

/** where the app has a thing that is in a box or packet; null = it is in neither */
export function whereText(ref: Ref, ix: Index, name: (no: string) => string): string | null {
  const box = ref.boxId ? ix.boxes.find((b) => b.id === ref.boxId) : null; const at = box ? boxTitle(box) : null;
  if (ref.packetId) { const p = ix.boxes.find((b) => b.id === ref.packetId); return `Inside ${p ? name(p.box_no) : 'a packet'}${at ? ` in ${at}` : ' (in no box)'}`; }
  return at ?? (ref.type === 'packet' ? 'In no box' : null);
}

export interface Seen { key: string; type: Kind | 'unknown'; id: string | null; no: string; at: string; /** where the app had it when it was scanned */ where: string | null; /** why it cannot simply be moved into this box */ cannot?: string }
export interface Resolved extends Seen { bucket: 'missing' | 'unexpected'; how: string; done_at: string }
export interface Check { v: 1; started: string; by: string; scans: Record<string, Seen>; resolved: Record<string, Resolved> }
export const newCheck = (by: string, now = new Date().toISOString()): Check => ({ v: 1, started: now, by, scans: {}, resolved: {} });

/** a second scan of the same thing is never counted twice. A label not known before and known now takes the unknown one's place */
export function addScan(c: Check, s: Seen): { check: Check; dup: boolean } {
  if (c.scans[s.key]) return { check: c, dup: true };
  const scans = { ...c.scans, [s.key]: s }; if (s.type !== 'unknown') delete scans[unknownKey(s.no)];
  return { check: { ...c, scans }, dup: false };
}
export const unknownKey = (code: string) => `unknown:${code.toUpperCase()}`;
export function removeScan(c: Check, key: string): Check { const scans = { ...c.scans }; delete scans[key]; return { ...c, scans }; }
export const resolve = (c: Check, s: Seen, bucket: Resolved['bucket'], how: string, now = new Date().toISOString()): Check =>
  ({ ...c, resolved: { ...c.resolved, [s.key]: { ...s, bucket, how, done_at: now } } });

export interface Row { key: string; type: Kind | 'unknown'; id: string | null; no: string; where: string | null; at: string | null; resolution: string | null; /** done: nothing to do any more */ closed: boolean }
export interface Buckets { matched: Row[]; missing: Row[]; unexpected: Row[] }

/** `expected`: the chocolates, packets and loose pieces the app has in this box now; `where`: the box's name */
export function buckets(expected: { key: string; type: Kind; id: string; no: string }[], c: Check, where: string): Buckets {
  const here = new Set(expected.map((e) => e.key)); const out: Buckets = { matched: [], missing: [], unexpected: [] };
  for (const e of expected) {
    const s = c.scans[e.key]; const r = c.resolved[e.key];
    const row: Row = { key: e.key, type: e.type, id: e.id, no: e.no, where, at: s?.at ?? null, resolution: r?.how ?? null, closed: false };
    (s ? out.matched : out.missing).push(row);
  }
  for (const s of Object.values(c.scans)) if (!here.has(s.key)) {
    const r = c.resolved[s.key]; out.unexpected.push({ key: s.key, type: s.type, id: s.id, no: s.no, where: s.where, at: s.at, resolution: r?.how ?? null, closed: false });
  }
  // taken out or moved away while it was missing: it stays on the report
  for (const r of Object.values(c.resolved)) if (r.bucket === 'missing' && !here.has(r.key) && !c.scans[r.key])
    out.missing.push({ key: r.key, type: r.type, id: r.id, no: r.no, where: r.where, at: null, resolution: r.how, closed: true });
  return out;
}
export const openCount = (rows: Row[]) => rows.filter((r) => !r.closed).length;

// ── kept on the phone, per box ──
const K = (boxId: string) => `pearl-boxcheck:${boxId}`;
export function loadCheck(boxId: string): Check | null {
  try { const c = JSON.parse(localStorage.getItem(K(boxId)) ?? 'null') as Check | null; return c?.v === 1 && c.scans && c.resolved ? c : null; } catch { return null; }
}
export function saveCheck(boxId: string, c: Check | null) {
  try { if (c) localStorage.setItem(K(boxId), JSON.stringify(c)); else localStorage.removeItem(K(boxId)); } catch { /* storage blocked: the count lives until the page closes */ }
}
