// REJECT / OK of pieces about to be labelled (PR 5B). A label must never print without its word just because the question failed, so this
// throws instead of answering "none". piece_label_info answers only for pieces that have a cycle; a piece held before its batch's first
// cycle is read from its cell.
import { supabase } from './supabase';

export type PieceInfo = Record<string, { machine: string | null; run: string | null; hold?: string | null }>;
const CHECK_MS = 8000;

async function ask(keys: string[]): Promise<{ info: PieceInfo; held: Record<string, string> }> {
  const sb = supabase();
  const cells = (col: 'block' | 'seed') => sb.from('batch_cells').select(`hold_decision, piece:${col}s!inner(${col}_no)`).in(`piece.${col}_no`, keys)
    .not('held_at_cycle', 'is', null).is('released_at', null).is('deleted_at', null);
  const [i, b, s] = await Promise.all([sb.rpc('piece_label_info', { p_keys: keys }), cells('block'), cells('seed')]);
  const bad = i.error ?? b.error ?? s.error; if (bad) throw new Error(bad.message);
  const held: Record<string, string> = {};
  for (const r of [...(b.data ?? []), ...(s.data ?? [])] as unknown as { hold_decision: string | null; piece: { block_no?: string; seed_no?: string } | null }[]) {
    const no = r.piece?.block_no ?? r.piece?.seed_no; if (no && r.hold_decision) held[no] = r.hold_decision;
  }
  return { info: (i.data ?? {}) as PieceInfo, held };
}

export function labelInfo(keys: string[]) {
  return new Promise<{ info: PieceInfo; held: Record<string, string> }>((ok, no) => {
    const t = setTimeout(() => no(new Error('timeout')), CHECK_MS);
    ask(keys).then(ok, no).finally(() => clearTimeout(t));
  });
}
