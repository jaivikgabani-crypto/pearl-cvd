// box_board says a piece is 'in_batch' both while it is in a machine and while its batch waits between cycles, when the piece lies in its box (02-01-2027:
// BOX-5 read "Box is empty" with 21 packets inside). So the board is read together with what really is out: the batches on a machine (running, or loaded and
// not started) and the open polish jobs (batch pieces stay 'in_batch' there). Only a piece known to be neither is marked `between`; if one of these reads
// fails nothing is marked, and the piece shows as out, as before.
import type { Box } from './boxView';
import { supabase } from './supabase';

type Cell = { block_id: string | null; seed_id: string | null; released_at: string | null; held_at_cycle: number | null; deleted_at: string | null };
/** a cell with a block holds the block; its seed_id is the mother seed */
export const inCells = (cells: Cell[]) => cells.filter((c) => !c.released_at && c.held_at_cycle == null && !c.deleted_at).map((c) => (c.block_id ?? c.seed_id)!);

export function markBetween(boxes: Box[], out: ReadonlySet<string>): Box[] {
  const mark = (l: Box['items']) => l.map((i) => (i.status === 'in_batch' && !out.has(i.id) ? { ...i, between: true } : i));
  return boxes.map((b) => ({ ...b, items: mark(b.items), ...(b.seeds ? { seeds: mark(b.seeds) } : {}) }));
}

/** the pieces that are on a machine or at polish; null: not known */
async function outIds(): Promise<Set<string> | null> {
  const db = supabase();
  const [on, running, polish] = await Promise.all([
    db.from('machine_state').select('batch_id').not('batch_id', 'is', null),
    db.from('cycles').select('batch_id').eq('status', 'running').is('deleted_at', null),
    db.from('polish_jobs').select('polish_job_pieces(piece_id,held)').eq('status', 'issued').is('deleted_at', null),
  ]);
  if (on.error || running.error || polish.error) return null;
  const ids = [...new Set([...(on.data ?? []), ...(running.data ?? [])].map((x) => x.batch_id as string | null).filter((x): x is string => !!x))];
  // cells come nested under their batch: one row per batch, so no row limit cuts the list short
  const cells = ids.length ? await db.from('batches').select('batch_cells(block_id,seed_id,released_at,held_at_cycle,deleted_at)').in('id', ids) : { data: [], error: null };
  if (cells.error) return null;
  return new Set([
    ...((cells.data ?? []) as unknown as { batch_cells: Cell[] | null }[]).flatMap((b) => inCells(b.batch_cells ?? [])),
    ...((polish.data ?? []) as unknown as { polish_job_pieces: { piece_id: string | null; held: boolean }[] | null }[]).flatMap((j) => (j.polish_job_pieces ?? []).filter((p) => !p.held && p.piece_id).map((p) => p.piece_id!)),
  ]);
}

/** box_board, with the pieces that wait between cycles marked as lying in their box */
export async function boxBoard() {
  const [board, out] = await Promise.all([supabase().rpc('box_board'), outIds().catch(() => null)]);
  if (board.error || !out || !Array.isArray(board.data)) return board;
  return { ...board, data: markBetween(board.data as Box[], out) };
}
