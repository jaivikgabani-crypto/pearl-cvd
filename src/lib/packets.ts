// Self-decoding packet numbers (owner 20-12-2026, locked standard): PK · PE##-MMMNN · C# (Hold: -HOLD, Trial: · TR).
// A partial issue splits the packet: the issued pieces are -A, what stays is -B; the next split of the same packet -C / -D, and so on
// (storage_boxes.split_seq counts the splits, 0134 packet.split). Never an unrelated PKT-2. The DB serial (PKT-1) stays underneath for
// QR labels and lookups, and old numbers (PKT-1, C1073, B22408) keep working in every search.
import { useEffect, useState } from 'react';
import { codeSearch, packetCode } from './peCode';
import { supabase } from './supabase';

export type PacketInfo = { box_no: string; split_seq: number; name: string | null; machine: string | null; run: string | null; cycle: number | null; trial: boolean; chocolate: string | null };

/** 0 → A, 1 → B … 25 → Z, 26 → AA */
export const splitLetter = (n: number): string => (n < 26 ? String.fromCharCode(65 + n) : splitLetter(Math.floor(n / 26) - 1) + String.fromCharCode(65 + (n % 26)));
/** the letter the packet itself carries now (after its splits): none, B, D, F … */
export const keptLetter = (seq: number) => (seq > 0 ? splitLetter(2 * seq - 1) : null);
/** the letters of the next split: issued pieces / what stays in the packet */
export const nextSplit = (seq: number) => ({ issued: splitLetter(2 * seq), kept: splitLetter(2 * seq + 1) });

const hold = (i: Pick<PacketInfo, 'name'>) => /\bhold\b/i.test(i.name ?? '');
/** PK · PE04-MAY01 · C1-B (or the old PKT-1 when nothing is known about its blocks yet) */
export function packetTitle(i: PacketInfo | null | undefined, box_no?: string, split?: string | null): string {
  if (!i || (!i.machine && !i.run)) return box_no ?? i?.box_no ?? 'Packet';
  const letter = split !== undefined ? split : keptLetter(i.split_seq);
  const s = [letter, hold(i) ? 'HOLD' : null].filter(Boolean).join('-');
  return packetCode(i.machine, i.run, { cycle: i.cycle, trial: i.trial, split: s || null });
}

/** search a packet by its new code, the old PKT no., its parent chocolate (C1073), run (PE04 MAY01-26) or any block in it (B22408) */
export const packetMatch = (q: string, i: PacketInfo | null | undefined, box_no: string, more: (string | null | undefined)[] = []) =>
  codeSearch(q, [packetTitle(i, box_no), box_no, i?.chocolate, i?.machine, i?.run, i?.name, ...more], ['pk', 'hold', 'tr']);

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
export type PItem = { id: string; no: string; code: string | null; weight: number | null; height: number | null; length?: number | null; width?: number | null; run: string | null; machine: string | null };
export type PBox = { id: string; box_no: string; name: string | null; location: string | null; purpose?: string; items: PItem[] };

/** the packets on box_board (cached like /boxes), only those holding blocks */
export function usePacketBoard(): PBox[] | null {
  const [list, setList] = useState<PBox[] | null>(null);
  useEffect(() => {
    let stop = false;
    void (async () => {
      const { kvGet } = await import('./db');
      const c = await kvGet<PBox[]>('boxes'); if (c && !stop) setList(c.filter((b) => b.purpose === 'packet'));
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const { data } = await supabase().rpc('box_board');
      if (data && !stop) setList((data as PBox[]).filter((b) => b.purpose === 'packet'));
    })();
    return () => { stop = true; };
  }, []);
  return list;
}

/** one label to print after an issue (Brother 62 × 28.9 mm) */
export type PktLabel = { code: string; qr: string; machine: string | null; run: string | null; pcs: number; ct: number; avgH: number | null; tag: string };
const sumCt = (xs: PItem[]) => Math.round(xs.reduce((t, i) => t + Number(i.weight ?? 0), 0) * 100 + 1e-6) / 100;
const avgH = (xs: PItem[]) => { const h = xs.map((i) => Number(i.height) || 0).filter((x) => x > 0); return h.length ? h.reduce((a, b) => a + b, 0) / h.length : null; };

/** after an issue: the packet splits to make (partial issue) and the labels to offer: -A (issued) + -B (stays), or the whole packet */
export function issueLabels(src: Record<string, { box: PBox; ids: string[] }>, codes: Record<string, PacketInfo>) {
  const splits: { box_id: string; expect_seq: number }[] = []; const labels: (PktLabel & { group: string; part: 'issued' | 'kept' | 'whole' })[] = [];
  for (const { box, ids } of Object.values(src)) {
    if (!ids.length) continue;
    const info = codes[box.id]; const seq = info?.split_seq ?? 0; const out = box.items.filter((i) => ids.includes(i.id)); const left = box.items.filter((i) => !ids.includes(i.id));
    const one = out.find((i) => i.machine || i.run) ?? null; const base = { machine: info?.machine ?? one?.machine ?? null, run: info?.run ?? one?.run ?? null };
    if (!left.length) { labels.push({ ...base, group: box.id, part: 'whole', code: packetTitle(info, box.box_no), qr: `PEARLBOX|${box.id}|${box.box_no}`, pcs: out.length, ct: sumCt(out), avgH: avgH(out), tag: 'Issued · whole packet' }); continue; }
    splits.push({ box_id: box.id, expect_seq: seq });
    const L = nextSplit(seq); const has = !!info && (!!info.machine || !!info.run);
    const issuedCode = has ? packetTitle(info, box.box_no, L.issued) : `${box.box_no}-${L.issued}`;
    const keptCode = has ? packetTitle(info, box.box_no, L.kept) : `${box.box_no}-${L.kept}`;
    labels.push({ ...base, group: box.id, part: 'issued', code: issuedCode, qr: `PEARLPKT|${box.id}|${issuedCode}`, pcs: out.length, ct: sumCt(out), avgH: avgH(out), tag: `Issued · -${L.issued}` });
    labels.push({ ...base, group: box.id, part: 'kept', code: keptCode, qr: `PEARLBOX|${box.id}|${box.box_no}`, pcs: left.length, ct: sumCt(left), avgH: avgH(left), tag: `Stays in packet · -${L.kept}` });
  }
  return { splits, labels };
}
export const PKT_PRINT_KEY = 'pearl-pktlabels';
/** hand the labels to /pktlabel (same tab) */
export const openLabels = (labels: PktLabel[], go: (href: string) => void) => { try { sessionStorage.setItem(PKT_PRINT_KEY, JSON.stringify(labels)); } catch { /* private mode */ } go('/pktlabel'); };
