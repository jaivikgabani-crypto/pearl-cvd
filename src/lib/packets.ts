// Self-decoding packet numbers (owner 20-12-2026, locked standard): PK · PE##-MMMNN · C# (Hold: -HOLD, Trial: · TR).
// A partial issue splits the packet: the issued pieces are -A, what stays is -B; the next split of the same packet -C / -D, and so on
// (storage_boxes.split_seq counts the splits, 0134 packet.split). Never an unrelated PKT-2. The DB serial (PKT-1) stays underneath for
// QR labels and lookups, and old numbers (PKT-1, C1073, B22408) keep working in every search.
import type { BoxRole, PieceState } from './boxRole';
import { useEffect, useMemo, useState } from 'react';
import { rememberBoxes } from './boxRole';
import { codeSearch, keptLetter, packetCode, runFrom, splitLetter } from './peCode';
import { STATUS_WORD } from './adminFix';
import { ctStats, type Weighed } from './facts';
import { supabase } from './supabase';
import { boxBoard } from '@/lib/boxBoard';

export type PacketInfo = { box_no: string; split_seq: number; name: string | null; machine: string | null; /** the machine its blocks came off, when the batch had moved (0176) */ now_machine?: string | null; run: string | null; cycle: number | null; trial: boolean; chocolate: string | null; /** a part of another packet, PKT-41-A (0179): its own letter, never split into new letters by packet.split */ letter?: string | null; holds?: string | null };

export { keptLetter, splitLetter };
/** the letters of the next split: issued pieces / what stays in the packet */
export const nextSplit = (seq: number) => ({ issued: splitLetter(2 * seq), kept: splitLetter(2 * seq + 1) });

const hold = (i: Pick<PacketInfo, 'name'>) => /\bhold\b/i.test(i.name ?? '');
/** REJECT / OK when the packet's name starts with it ("REJECT · PE27/AUG02-26 (20 pcs)"): printed big on its labels (owner 24-12-2026) */
export const packetTag = (name: string | null | undefined): 'REJECT' | 'OK' | null => (/^\s*(reject|ok)(?![a-z0-9])/i.exec(name ?? '')?.[1].toUpperCase() as 'REJECT' | 'OK' | undefined) ?? null;
/** PK · PE04-MAY01 · C1-B (or the old PKT-1 when nothing is known about its blocks yet) */
export function packetTitle(i: PacketInfo | null | undefined, box_no?: string, split?: string | null): string {
  if (!i || (!i.machine && !i.run)) return box_no ?? i?.box_no ?? 'Packet';
  const letter = split !== undefined ? split : i.letter ?? keptLetter(i.split_seq);
  const s = [letter, hold(i) ? 'HOLD' : null].filter(Boolean).join('-');
  return packetCode(i.now_machine ?? i.machine, runFrom(i.machine, i.run), { cycle: i.cycle, trial: i.trial, split: s || null });
}

/** the same inside a sentence, with the old number beside it: "PK · PE04-MAY01 · C1 (PKT-1)"; once only when that is all there is */
export const packetText = (i: PacketInfo | null | undefined, box_no: string) => { const t = packetTitle(i, box_no); return t === box_no ? t : `${t} (${box_no})`; };

/** search a packet by its new code, the old PKT no., its parent chocolate (C1073), run (PE04 MAY01-26) or any block in it (B22408) */
export const packetMatch = (q: string, i: PacketInfo | null | undefined, box_no: string, more: (string | null | undefined)[] = []) =>
  codeSearch(q, [packetTitle(i, box_no), box_no, i?.chocolate, i?.machine, i?.now_machine, i?.run, i?.name, ...more], ['pk', 'hold', 'tr']);

const cache = new Map<string, PacketInfo>();
/** packet_codes (0134) for these packets, cached for the page's life; {} until it loads, or when the server does not have it yet */
export function usePacketCodes(ids: string[]): Record<string, PacketInfo> {
  const key = [...new Set(ids)].sort().join(',');
  const [got, setGot] = useState<Record<string, PacketInfo>>(() => Object.fromEntries(ids.filter((id) => cache.has(id)).map((id) => [id, cache.get(id)!])));
  useEffect(() => {
    if (!key) return; const want = key.split(','); const miss = want.filter((id) => !cache.has(id));
    const done = () => setGot(Object.fromEntries(want.filter((id) => cache.has(id)).map((id) => [id, cache.get(id)!])));
    if (!miss.length || typeof navigator === 'undefined' || !navigator.onLine) { done(); return; }
    let stop = false;
    void supabase().rpc('packet_codes', { p_ids: miss }).then(({ data }) => {
      for (const [id, v] of Object.entries((data ?? {}) as Record<string, PacketInfo>)) cache.set(id, v);
      if (!stop) done(); });
    return () => { stop = true; };
  }, [key]);
  return got;
}
/** forget cached codes (after a split the letters move on) */
export const dropPacketCodes = (ids: string[]) => ids.forEach((id) => cache.delete(id));

// ---- packets as pickable stock on /laser and /polish issue (owner 20-12-2026) ----
export type PItem = { id: string; no: string; code: string | null; weight: number | null; height: number | null; length?: number | null; width?: number | null; pcs?: number | null; run: string | null; machine: string | null; /** where it is, and OK / REJECT while it is on hold */ status?: string | null; hold?: string | null; type?: 'block' | 'seed'; /** for the box rules (0190) */ state?: PieceState | null; /** weighed together with others (0178) */ lot?: Weighed['lot'] };
export type PBox = { id: string; box_no: string; name: string | null; location: string | null; purpose?: string; /** what a vault box is for */ role?: BoxRole | null; /** the box this packet is kept in */ in_box_no?: string | null; items: PItem[]; seeds?: PItem[] };

/** the pieces of a packet that can be issued now, and in plain words why the others stay: the server refuses them after the PIN (audit 25-12-2026, PKT-17 = 17 REJECT
 *  pieces). `home`: pieces of the batches that stand separated in the Lab, they go with their batch */
export function packetFree(items: PItem[], home: ReadonlySet<string>): { free: PItem[]; left: string } {
  const why = (i: PItem) => (home.has(i.id) || !i.status || i.status === 'available' || i.status === 'finished' ? null : i.status === 'in_batch' ? (i.hold ? `on hold (${i.hold})` : 'on hold or in a batch on a machine') : STATUS_WORD[i.status] ?? i.status);
  const n = new Map<string, number>(); const free = items.filter((i) => { const w = why(i); if (w) n.set(w, (n.get(w) ?? 0) + 1); return !w; });
  return { free, left: [...n].map(([w, k]) => `${k} ${k === 1 ? 'piece is' : 'pieces are'} ${w}`).join(', ') };
}

// several parts of one screen use it: one request for all of them
let flight: { at: number; p: PromiseLike<{ data: unknown }> } | null = null;
const askBoard = () => { if (!flight || Date.now() - flight.at > 5000) flight = { at: Date.now(), p: boxBoard() }; return flight.p; };
/** every box and packet with what is in it (box_board, cached like /boxes) */
export function useBoxBoard(): PBox[] | null {
  const [list, setList] = useState<PBox[] | null>(null);
  useEffect(() => {
    let stop = false;
    void (async () => {
      const { kvGet } = await import('./db');
      const c = await kvGet<PBox[]>('boxes'); if (c && !stop) setList(c);
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const { data } = await askBoard();
      if (data && !stop) setList(data as PBox[]);
    })();
    return () => { stop = true; };
  }, []);
  useMemo(() => rememberBoxes(list as Parameters<typeof rememberBoxes>[0]), [list]);
  return list;
}
const packetsIn = (l: PBox[] | null) => l?.filter((b) => b.purpose === 'packet') ?? null;
/** only the packets */
export function usePacketBoard(): PBox[] | null { const all = useBoxBoard(); return useMemo(() => packetsIn(all), [all]); }
/** the storage box a piece is in now, through its packet too; null = in no box */
export function useBoxOf(): (id: string) => string | null {
  const all = useBoxBoard(); return useMemo(() => { const m = new Map<string, string | null>(); for (const b of all ?? []) for (const i of [...b.items, ...(b.seeds ?? [])]) m.set(i.id, b.purpose === 'packet' ? b.in_box_no ?? null : b.box_no); return (id: string) => m.get(id) ?? null; }, [all]);
}
/** the lot a piece in a box or packet was weighed with (0178) */
export function useLotOf(): (id: string | null | undefined) => Weighed['lot'] {
  const all = useBoxBoard(); return useMemo(() => { const m = new Map((all ?? []).flatMap((b) => [...b.items, ...(b.seeds ?? [])]).map((i) => [i.id, i.lot])); return (id) => (id ? m.get(id) : null); }, [all]);
}

/** one label to print after an issue (Brother 62 × 28.9 mm) */
export type PktLabel = { code: string; qr: string; machine: string | null; run: string | null; pcs: number; ct: number | null; about?: boolean; avgH: number | null; tag: string; /** the laser / polish job it was split off */ job?: string | null; /** blocks unless said */ kind?: 'blocks' | 'seeds'; /** the packet's own number, "from PKT-2" on the part that left it */ no?: string; /** the pieces on it: the label says their run and cycle */ nos?: string[] };
const labelCt = (xs: PItem[]) => { const w = ctStats(xs); return { ct: w.ct == null ? null : Number(w.ct), about: w.about }; };
const avgH = (xs: PItem[]) => { const h = xs.map((i) => Number(i.height) || 0).filter((x) => x > 0); return h.length ? h.reduce((a, b) => a + b, 0) / h.length : null; };

/** after an issue: the packet splits to make (partial issue) and the labels to offer: -A (issued) + -B (stays), or the whole packet */
/** The QR is the packet's short number alone (owner 31-12-2026): PKT-59-A names the part that left, PKT-59 what stayed. Labels printed before with
 *  PEARLJOB|laser|<job>|<code> still scan (scanResolve). */
export function issueLabels(src: Record<string, { box: PBox; ids: string[] }>, codes: Record<string, PacketInfo>, /** polish (0216): what stays keeps the packet's number, no split */ keep = false) {
  const splits: { box_id: string; expect_seq: number }[] = []; const labels: (PktLabel & { group: string; part: 'issued' | 'kept' | 'whole' })[] = [];
  for (const { box, ids } of Object.values(src)) {
    if (!ids.length) continue;
    const info = codes[box.id]; const seq = info?.split_seq ?? 0; const out = box.items.filter((i) => ids.includes(i.id)); const left = box.items.filter((i) => !ids.includes(i.id));
    const one = out.find((i) => i.machine || i.run) ?? null; const base = { no: box.box_no, machine: info?.machine ?? one?.machine ?? null, run: info?.run ?? one?.run ?? null };
    if (!left.length) { labels.push({ ...base, group: box.id, part: 'whole', code: packetTitle(info, box.box_no), qr: box.box_no, pcs: out.length, nos: out.map((i) => i.no), ...labelCt(out), avgH: avgH(out), tag: 'Issued · whole packet' }); continue; }
    // a part of a packet keeps its letter; what comes back in parts gets the next letters by itself (0179)
    if (info?.letter || keep) { const code = packetTitle(info, box.box_no);
      labels.push({ ...base, no: `from ${box.box_no}`, group: box.id, part: 'issued', code, qr: box.box_no, pcs: out.length, nos: out.map((i) => i.no), ...labelCt(out), avgH: avgH(out), tag: `Issued · ${out.length} of ${box.items.length} pcs` });
      labels.push({ ...base, group: box.id, part: 'kept', code, qr: box.box_no, pcs: left.length, nos: left.map((i) => i.no), ...labelCt(left), avgH: avgH(left), tag: 'Stays in packet' }); continue; }
    splits.push({ box_id: box.id, expect_seq: seq });
    const L = nextSplit(seq); const has = !!info && (!!info.machine || !!info.run);
    const issuedCode = has ? packetTitle(info, box.box_no, L.issued) : `${box.box_no}-${L.issued}`;
    const keptCode = has ? packetTitle(info, box.box_no, L.kept) : `${box.box_no}-${L.kept}`;
    labels.push({ ...base, no: `from ${box.box_no}`, group: box.id, part: 'issued', code: issuedCode, qr: `${box.box_no}-${L.issued}`, pcs: out.length, nos: out.map((i) => i.no), ...labelCt(out), avgH: avgH(out), tag: `Issued · -${L.issued}` });
    labels.push({ ...base, group: box.id, part: 'kept', code: keptCode, qr: box.box_no, pcs: left.length, nos: left.map((i) => i.no), ...labelCt(left), avgH: avgH(left), tag: `Stays in packet · -${L.kept}` });
  }
  return { splits, labels };
}
/** a label that holds exactly the pieces of one job carries the ct weighed at issue, not a share or a sum of the record */
export function weighedLabels<T extends PktLabel & { part: string }>(labels: T[], jobNos: (string | null)[], ct: number | null): T[] {
  const job = new Set(jobNos);
  return labels.map((l) => (ct !== null && l.part !== 'kept' && l.nos?.length === job.size && l.nos.every((n) => job.has(n)) ? { ...l, ct, about: false } : l));
}
/** what to say when a packet's split was refused after the issue was saved */
export const splitWarning = (nos: (string | undefined)[]) => (nos.length ? `Issued, but the split of ${nos.filter(Boolean).join(', ')} was not saved: the packet keeps its old letter. Open the packet before printing its label.` : null);
export const PKT_PRINT_KEY = 'pearl-pktlabels';
/** hand the labels to /pktlabel (same tab) */
export const openLabels = (labels: PktLabel[], go: (href: string) => void) => { try { sessionStorage.setItem(PKT_PRINT_KEY, JSON.stringify(labels)); } catch { /* private mode */ } go('/pktlabel'); };
