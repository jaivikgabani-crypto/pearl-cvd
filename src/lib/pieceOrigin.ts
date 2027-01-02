// Where a piece on a batch came from (02-01-2027): sliced, seed removed, polished, a trial run, an earlier batch or cycle, or bought.
// Read only, from tables every stock and machine role may already read; the rules here, the reads in usePieceOrigins.
export type Facts = {
  seeds: { id: string; origin: string | null; from_block_id: string | null; purchase_id: string | null }[];
  blocks: { id: string; seed_id: string | null; parent_block_id: string | null; chocolate_id: string | null; purchase_id: string | null }[];
  /** seeds the laser took out of a block: the seed → the block it was in */
  removed: { seed_id: string; block_id: string }[];
  /** block id → its number */
  blockNos: Record<string, string>;
  /** every live cell these pieces have ever had */
  cells: { batch_id: string; seed_id: string | null; block_id: string | null; created_at: string; from_box_id: string | null; added_at_cycle: number | null }[];
  batches: { id: string; batch_no: string | null; is_trial: boolean | null }[];
  /** polish jobs that came back, per piece */
  polished: { piece_id: string; received_at: string }[];
  boxes: { id: string; box_no: string; name: string | null; box_role: string | null }[];
};
export type Step = { label: string; /** the parent piece */ piece?: string; /** the batch it came from */ batch?: { id: string; no: string | null }; /** the box it was taken from */ box?: Facts['boxes'][number] };
export type Here = { batchId: string; /** completed cycles of this batch */ done: number };

/** newest first: this batch's earlier cycles, polish, the batch before, how the piece was made */
export function originSteps(id: string, f: Facts, here: Here): Step[] {
  const mine = f.cells.filter((c) => (c.seed_id ?? c.block_id) === id).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const now = [...mine].reverse().find((c) => c.batch_id === here.batchId);
  const before = [...mine].reverse().find((c) => c.batch_id !== here.batchId && (!now || c.created_at < now.created_at));
  const out: Step[] = [];
  if (here.done >= Math.max(1, now?.added_at_cycle ?? 1)) out.push({ label: `Prior cycle C${here.done} → C${here.done + 1}` });
  // polished since it left the batch before, and before it came here
  if (f.polished.some((p) => p.piece_id === id && (!before || p.received_at >= before.created_at) && (!now || p.received_at <= now.created_at))) out.push({ label: 'From Polish' });
  const box = f.boxes.find((b) => b.id === now?.from_box_id);
  const prev = before && f.batches.find((b) => b.id === before.batch_id);
  if (before && prev) out.push({ label: prev.is_trial ? 'From Trial Run' : 'From an earlier batch', batch: { id: prev.id, no: prev.batch_no }, box });
  const seed = f.seeds.find((s) => s.id === id); const block = f.blocks.find((b) => b.id === id);
  const no = (b: string | null | undefined) => (b ? f.blockNos[b] : undefined);
  const removed = f.removed.find((r) => r.seed_id === id);
  if (seed?.origin === 'slice') out.push({ label: 'From Slicing', piece: no(seed.from_block_id) });
  else if (removed) out.push({ label: 'From Seed Remove', piece: no(removed.block_id) });
  else if (seed?.purchase_id || block?.purchase_id) out.push({ label: 'Purchase' });
  else if (block?.parent_block_id) out.push({ label: 'Cut from a block', piece: no(block.parent_block_id) });
  return out;
}
