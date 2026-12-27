'use client';
// A scan on a screen that picks pieces: this phone first (findScan), then the server for what the phone cannot know: the cycle and cell of a piece,
// a number with no name here, the pieces of a job. Offline: what the phone knows, and the person picks when it is not certain.
import { type Batch, lastCycleNo } from './floor';
import { fetchOpenJob, type OpenJob } from './openJob';
import type { PacketInfo, PBox } from './packets';
import { loadPeNames, peShown } from './peNames';
import { findScan, type Found, readScan, sameRun, type Scan, type ScanBatch, type ScanHit, type ScanPacket, type ScanPiece } from './scanResolve';
import type { ScanHit as ServerHit } from './scanRoute';
import { normalizeScan } from './shortcode';
import { supabase } from './supabase';

export interface ScanOn { pieces: ScanPiece[]; packets?: ScanPacket[]; batches?: ScanBatch[] }
/** `lot`: the hits are the pieces of one issued lot, picked together */
/** `job`: nothing to pick here, but the lot is at the laser or at polish now */
export interface Asked extends Found { scan: Scan; lot?: boolean; job?: OpenJob | null }
export const infoOf = (no: string) => peShown(no).info;
const soon = <T,>(p: PromiseLike<T>, ms = 5000): Promise<T | null> => Promise.race([Promise.resolve(p).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))]);

/** the packets of the board with their code (packet_codes), as findScan wants them; the letter of a split packet comes from there too */
export const scanPackets = (list: PBox[] | null, codes: Record<string, PacketInfo>): ScanPacket[] => (list ?? []).filter((b) => b.items.length > 0).map((b) => { const c = codes[b.id];
  return { id: b.id, no: b.box_no, machine: c?.machine ?? b.items[0].machine, now_machine: c?.now_machine, run: c?.run ?? b.items[0].run, cycle: c?.cycle, split_seq: c?.split_seq, letter: c?.letter }; });
export const scanBatch = (b: Batch): ScanBatch => ({ id: b.id, no: b.batch_no, machine: b.ident_machine ?? b.last_cycle?.machine, now_machine: b.last_cycle?.machine, run: b.ident_run ?? b.last_cycle?.run_no, cycle: lastCycleNo(b) || null, chocolate: b.last_cycle?.chocolate?.chocolate_no });

export async function askScan(raw: string, on: ScanOn): Promise<Asked> {
  const scan = readScan(raw); const look = () => findScan(scan, { ...on, info: infoOf }); let f = look(); const online = typeof navigator !== 'undefined' && navigator.onLine; let job: OpenJob | null = null;
  if (!online) return { ...f, scan };
  // the label of the issued half of a packet: its job says which pieces (after the job is back they are in stock again)
  if (scan.job?.id && scan.pe && (scan.job.kind === 'laser' || scan.job.kind === 'polish')) {
    const r = await soon(supabase().rpc('process_challan', { p_type: scan.job.kind, p_ids: [scan.job.id] })); const nos = ((r?.data as { jobs?: { pieces: { piece_no: string }[] }[] } | null)?.jobs?.[0]?.pieces ?? []).map((p) => p.piece_no);
    const here = on.pieces.filter((p) => nos.includes(p.no)); await soon(loadPeNames(here.map((p) => p.no)));
    const hits = here.filter((p) => { const i = infoOf(p.no); return sameRun(scan.pe!, i?.machine ?? p.machine, i?.run ?? p.run, i?.now_machine ?? p.machine); }).map((p): ScanHit => ({ t: 'piece', id: p.id }));
    return hits.length ? { scan, hits, sure: false, lot: true, note: `${scan.said}: ${hits.length} ${hits.length === 1 ? 'piece' : 'pieces'} of this issued lot ${hits.length === 1 ? 'is' : 'are'} here. Count them, then tap.` } : { ...f, scan };
  }
  if (f.ask || f.hits.length > 1) {
    const ids = new Set(f.hits.filter((h) => h.t === 'piece').map((h) => h.id));
    await soon(loadPeNames(on.pieces.filter((p) => ids.has(p.id)).map((p) => p.no))); f = look();
  }
  if (!f.hits.length && !f.note) {
    const r = await soon(supabase().rpc('scan_lookup', { p_code: normalizeScan(raw) })); const got = r?.data as ServerHit | null | undefined;
    const opts = got?.type === 'choose' ? got.options ?? [] : got ? [got] : [];
    const hits = opts.flatMap((o): ScanHit[] => { const p = on.pieces.find((x) => x.id === o.id); if (p) return [{ t: 'piece', id: p.id }];
      if (on.packets?.some((x) => x.id === o.id)) return [{ t: 'packet', id: o.id! }];
      const b = on.batches?.find((x) => x.id === o.id || x.id === o.batch_id); if (b) return [{ t: 'batch', id: b.id }];
      // the batch was named, its chocolate is what lies here
      const c = (o as { type?: string }).type === 'batch' && o.no ? on.pieces.find((x) => x.type === 'chocolate' && x.batch === o.no) : null; return c ? [{ t: 'piece', id: c.id }] : []; });
    const one = [...new Map(hits.map((h) => [h.id, h])).values()];
    // the same thing by its own number: certain. A batch found through one of its pieces: the person says yes first
    f = { hits: one, sure: one.length === 1 && opts.length === 1 && (one[0].t === 'batch') === (got?.type === 'batch') };
    const o = opts.length === 1 ? opts[0] as { id?: string; type?: string } : null; if (!one.length && o?.id && o.type !== 'machine') job = await soon(fetchOpenJob(o.type === 'packet' || o.type === 'batch' ? o.type : 'piece', o.id));
  }
  // the answer names what was found by its Pearl Exim code, so the name is read before it is said
  const no = (h: ScanHit) => (h.t === 'piece' ? on.pieces : h.t === 'packet' ? on.packets ?? [] : on.batches ?? []).find((x) => x.id === h.id)?.no;
  await soon(loadPeNames(f.hits.slice(0, 30).map(no).filter((x): x is string => !!x)), 1500);
  return { ...f, scan, job };
}
