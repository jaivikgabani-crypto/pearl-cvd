'use client';
// Reading what the cropper needs, and saving its crops (owner 24-12-2026).
import type { CropCell, CycleTimes } from './blockCrops';
import type { Layout } from './layout';
import { supabase } from './supabase';

type Row = Omit<CropCell, 'piece_id' | 'piece_no'> & { seed_id: string | null; block_id: string | null; seed: { seed_no: string } | null; block: { block_no: string } | null };
/** what saving the rows needs (0162) */
export interface CropBatch { status: string; layout: Layout | null; layout_version: number | null; holder_size: number | null; seed_size: number | null }
/** the pieces of a batch with the cycles they were in, and when its cycles ended */
export async function cropCells(batchId: string): Promise<{ cells: CropCell[]; cycles: CycleTimes[]; batch: CropBatch | null }> {
  const sb = supabase();
  const [a, b, c] = await Promise.all([
    sb.from('batch_cells').select('id, cell_no, row, col, piece_type, x_mm, added_at_cycle, held_at_cycle, seed_id, block_id, seed:seeds!batch_cells_seed_id_fkey(seed_no), block:blocks!batch_cells_block_id_fkey(block_no)').eq('batch_id', batchId).is('deleted_at', null),
    sb.from('cycles').select('cycle_no, end_at').eq('batch_id', batchId).is('deleted_at', null),
    sb.from('batches').select('status, layout, layout_version, holder_size, seed_size').eq('id', batchId).maybeSingle()]);
  if (a.error || b.error) throw new Error('The pieces of this batch could not be read. Check the connection.');
  const cells = ((a.data ?? []) as unknown as Row[]).flatMap((c) => { const id = c.piece_type === 'seed' ? c.seed_id : c.block_id; return id ? [{ ...c, piece_id: id, piece_no: (c.piece_type === 'seed' ? c.seed?.seed_no : c.block?.block_no) ?? null }] : []; });
  return { cells, cycles: (b.data ?? []) as CycleTimes[], batch: (c.data ?? null) as CropBatch | null };
}

export interface CropItem { type: 'seed' | 'block'; id: string; photo: { id: string; path: string; taken_at: string } }
/** all crops in one call. Until 0161 is on the database, a supervisor's crops go through the older call, one piece at a time. */
export async function saveCropItems(batchId: string, items: CropItem[], canPurchase: boolean): Promise<void> {
  const { error } = await supabase().rpc('batch_crop_photos', { p_batch: batchId, p_items: items }); if (!error) return;
  const missing = error.code === 'PGRST202' || error.code === '42883' || /could not find the function/i.test(error.message);
  if (!missing) throw new Error(error.message.replace(/^[A-Z_]+: /, '').replace(/_/g, ' '));
  if (!canPurchase) throw new Error('Saving block photos is not switched on yet for operators (database update 0161). A supervisor can save them.');
  for (const it of items) {
    const { error: e } = await supabase().rpc('piece_add_photos', { p_type: it.type, p_id: it.id, p_photos: [{ ...it.photo, kind: 'piece' }] });
    if (e) throw new Error(e.message.replace(/_/g, ' '));
  }
}
