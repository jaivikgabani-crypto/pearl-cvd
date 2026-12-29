// A batch label (P1038) on a bag (29-12-2026): a Result label printed before its packet existed carries the batch number only. In the Vault it stands
// for what that batch is now: its chocolate, the packets its pieces lie in, loose pieces. Read only, from the tables the phone may already read.
// The screen takes the one match by itself and asks when there are several (boxes/PhysicalCheck, boxes/Vault).
import { type Box, inPkt, isPkt, type Item } from './boxView';
import { ctText, weigh } from './facts';
import { supabase } from './supabase';

/** "P1038", or the long "PE20/P00336" of before */
export const isBatchNo = (s: string) => /^(?:[A-Z]{1,3}\d+\/)?P\d{3,}$/i.test(s.trim());

export interface BatchMembers { id: string; no: string; /** its chocolates that still exist as chocolates */ chocolates: { id: string; no: string; status: string | null; pcs?: number | null; weight?: number | null }[]; /** its blocks and seeds */ pieces: Set<string> }

type Cell = { batch_id: string; block_id: string | null; seed_id: string | null; created_at: string | null };
const chunks = <T,>(a: T[], n = 80) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/** the pieces that did not go on into a later batch: theirs is the label now */
export function stillOf(batchId: string, ids: string[], cells: Cell[]): Set<string> {
  const last = new Map<string, Cell>();
  for (const c of cells) { const id = c.block_id ?? c.seed_id; if (!id) continue; const was = last.get(id); if (!was || (c.created_at ?? '') > (was.created_at ?? '')) last.set(id, c); }
  return new Set(ids.filter((id) => (last.get(id)?.batch_id ?? batchId) === batchId));
}

/** null = it could not be read */
export async function fetchBatchMembers(id: string, no: string): Promise<BatchMembers | null> {
  const db = supabase();
  const [ch, cells, sliced] = await Promise.all([
    db.from('chocolates').select('id, chocolate_no, status, total_pieces, current_weight, weight').eq('batch_id', id).is('deleted_at', null),
    db.from('batch_cells').select('block_id, seed_id').eq('batch_id', id).is('deleted_at', null),
    db.from('seeds').select('id').eq('from_batch_id', id).is('deleted_at', null)]);
  if (ch.error || cells.error || sliced.error) return null;
  const chocs = (ch.data ?? []) as { id: string; chocolate_no: string; status: string | null; total_pieces: number | null; current_weight: number | null; weight: number | null }[];
  const cut = chocs.length ? await db.from('blocks').select('id').in('chocolate_id', chocs.map((c) => c.id)).is('deleted_at', null) : { data: [], error: null };
  if (cut.error) return null;
  const ids = [...new Set([...((cells.data ?? []) as Cell[]).flatMap((c) => [c.block_id, c.seed_id]), ...((cut.data ?? []) as { id: string }[]).map((x) => x.id), ...((sliced.data ?? []) as { id: string }[]).map((x) => x.id)].filter((x): x is string => !!x))];
  const all: Cell[] = [];
  for (const part of chunks(ids)) {
    const list = part.join(',');
    const r = await db.from('batch_cells').select('batch_id, block_id, seed_id, created_at').or(`block_id.in.(${list}),seed_id.in.(${list})`).is('deleted_at', null);
    if (r.error) return null;
    all.push(...((r.data ?? []) as Cell[]));
  }
  return { id, no, chocolates: chocs.filter((c) => c.status !== 'consumed' && c.status !== 'scrapped').map((c) => ({ id: c.id, no: c.chocolate_no, status: c.status, pcs: c.total_pieces, weight: c.current_weight || c.weight })), pieces: stillOf(id, ids, all) };
}

/** a typed or scanned batch number: null = could not be read, 'none' = no such batch */
export async function findBatch(no: string): Promise<BatchMembers | 'none' | null> {
  const { data, error } = await supabase().from('batches').select('id, batch_no').eq('batch_no', no.trim().toUpperCase()).is('deleted_at', null).maybeSingle();
  if (error) return null;
  const b = data as { id: string; batch_no: string } | null;
  return b ? fetchBatchMembers(b.id, b.batch_no) : 'none';
}

export interface BatchLot { key: string; type: 'chocolate' | 'packet' | 'block' | 'seed'; id: string; no: string; /** the storage box it is in, through its packet too */ boxId: string | null; /** on the box board; a chocolate in no box is not */ onBoard: boolean;
  /** what of this batch it holds */ items: Item[]; /** pieces of other batches in the same packet */ others: number }

/** what the batch is now, one entry per thing a person can hold: its chocolates, its packets, its pieces that lie loose in a box */
export function batchLots(m: BatchMembers, boxes: Box[]): BatchLot[] {
  const out: BatchLot[] = []; const seen = new Set<string>(); const chocs = new Set(m.chocolates.map((c) => c.id));
  const storage = new Set(boxes.filter((b) => !isPkt(b)).map((b) => b.id));
  const kind = (i: Item) => (i.type === 'seed' ? 'seed' : i.type ? 'block' : 'chocolate') as 'seed' | 'block' | 'chocolate';
  for (const b of boxes) {
    if (isPkt(b)) {
      const mine = inPkt(b).filter((i) => m.pieces.has(i.id)); if (!mine.length) continue;
      out.push({ key: `packet:${b.id}`, type: 'packet', id: b.id, no: b.box_no, boxId: b.in_box_id && storage.has(b.in_box_id) ? b.in_box_id : null, onBoard: true, items: mine, others: inPkt(b).length - mine.length });
    } else for (const i of inPkt(b)) {
      const t = kind(i); if (t === 'chocolate' ? !chocs.has(i.id) : !m.pieces.has(i.id)) continue;
      seen.add(i.id); out.push({ key: `${t}:${i.id}`, type: t, id: i.id, no: i.no, boxId: b.id, onBoard: true, items: [i], others: 0 });
    }
  }
  // in no box: only what a person can still hold (not one that grows in a machine or has left)
  for (const c of m.chocolates) if (!seen.has(c.id) && (c.status === 'available' || c.status === 'at_laser')) out.push({ key: `chocolate:${c.id}`, type: 'chocolate', id: c.id, no: c.no, boxId: null, onBoard: false, others: 0,
    items: [{ id: c.id, no: c.no, code: null, weight: c.weight ?? null, pcs: c.pcs ?? null, height: null, color: null, run: null, machine: null, ended: null }] });
  return out;
}

/** which of them the label in hand can mean: those in this box; else those in any box; else the rest (in no box, at the laser …) */
export function preferredLots(all: BatchLot[], boxId?: string | null): BatchLot[] {
  const here = boxId ? all.filter((l) => l.boxId === boxId) : []; if (here.length) return here;
  const boxed = all.filter((l) => l.boxId); return boxed.length ? boxed : all;
}

/** "C3 · 28 pcs · 118.40 ct": what tells two bags of one batch apart */
export function batchFacts(l: BatchLot, cycle?: number | null): string {
  const pcs = l.type === 'chocolate' ? l.items[0]?.pcs : l.items.length;
  return [cycle ? `C${cycle}` : null, pcs ? `${pcs} pcs` : null, l.items.length ? ctText(weigh(l.items)) : null, l.others ? `+ ${l.others} of other batches` : null].filter(Boolean).join(' · ');
}
