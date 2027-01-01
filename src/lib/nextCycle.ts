// Make a batch is one flow (0206, owner 31-12-2026): when more than half of the pieces on the holder come from one batch and cycle, it is that
// batch's next cycle (C9 → C10); else it is a new batch. Nothing to choose, but "Start as new batch" is always there.
import { canContinue, type Batch, type Floor, lastCycleNo, type PieceRow } from './floor';

/** live = waiting in the lab (the same batch goes on) · closed = done without a Final (a new batch goes on from it) · the rest never go on */
export type ParentState = 'live' | 'closed' | 'final' | 'continued' | 'bare';
export interface Parent { no: string | null; machine: string | null; machine_id: string | null; run: string | null; cycle: number; state: ParentState }
/** piece_parents(): batches by id, and per free piece [batch id, cycle it left that batch after] */
export interface Parents { batches: Record<string, Parent>; pieces: Record<string, [string, number]> }
export const NO_PARENTS: Parents = { batches: {}, pieces: {} };

/** the waiting batches whose pieces can be put on the holder again */
export const waiting = (f: Pick<Floor, 'batches'>): Batch[] => (f.batches ?? []).filter((b) => canContinue(b) && (b.cells ?? []).every((c) => c.piece_id));
export const cycleOf = (b: Batch) => lastCycleNo(b) || (b.history_last ?? 0);
/** pieces joined in one chocolate go back in together: none left out, none added */
export const joined = (b: Batch) => b.last_cycle?.output !== 'pieces';

/** a waiting batch's cell as a piece of the picker; its height is the latest one measured, else none */
export function cellRows(b: Batch): { type: 'seed' | 'block'; row: PieceRow }[] {
  const prev = b.now_heights ?? b.last_cycle?.final_heights ?? {}; const size = Number(b.layout?.size) || Number(b.seed_size) || null;
  const run = b.ident_run ?? b.last_cycle?.run_no ?? null; const machine = b.ident_machine ?? b.last_cycle?.machine ?? null;
  return (b.cells ?? []).map((c) => { const h = prev[String(c.cell_no)] ?? (b.changed?.added ? c.start_height : null);   // a piece added since the last cycle has its stock height (0166)
    return { type: c.piece_type, row: [c.piece_id!, c.piece_no, c.barcode ?? '', c.start_weight, c.start_length ?? size, c.start_width ?? size, h ?? null, null, machine, run, null] as unknown as PieceRow }; });
}

/** the server's answer, with the waiting batches of this phone on top: their pieces are still in them */
export function withWaiting(server: Parents, live: Batch[]): Parents {
  const out: Parents = { batches: { ...server.batches }, pieces: { ...server.pieces } };
  for (const b of live) {
    out.batches[b.id] = { no: b.batch_no, machine: b.ident_machine ?? b.last_cycle?.machine ?? null, machine_id: null, run: b.ident_run ?? b.last_cycle?.run_no ?? null, cycle: cycleOf(b), state: 'live' };
    for (const c of (b.cells ?? [])) if (c.piece_id) out.pieces[c.piece_id] = [b.id, cycleOf(b)];
  }
  return out;
}

export interface Majority { id: string; parent: Parent; /** pieces of it on the holder */ n: number; total: number }
/** strictly more than half from one batch AND one cycle of it */
export function majority(ids: string[], p: Parents): Majority | null {
  const by = new Map<string, number>(); for (const id of ids) { const x = p.pieces[id]; if (x) by.set(`${x[0]} ${x[1]}`, (by.get(`${x[0]} ${x[1]}`) ?? 0) + 1); }
  const top = [...by].sort((a, b) => b[1] - a[1])[0]; if (!top || top[1] * 2 <= ids.length) return null;
  const [bid, cyc] = top[0].split(' '); const parent = p.batches[bid];
  // pieces held back earlier belong to an older cycle: they are not the batch's next one
  return parent && Number(cyc) === parent.cycle ? { id: bid, parent, n: top[1], total: ids.length } : null;
}
/** what the save will be */
export type Plan = { kind: 'next'; m: Majority; batch: Batch } | { kind: 'after'; m: Majority } | { kind: 'new'; m: Majority | null };
export function planOf(m: Majority | null, live: Batch[], asNew: boolean): Plan {
  const batch = m?.parent.state === 'live' ? live.find((b) => b.id === m.id) : undefined;
  if (asNew || !m) return { kind: 'new', m };
  return batch ? { kind: 'next', m, batch } : m.parent.state === 'closed' ? { kind: 'after', m } : { kind: 'new', m: null };
}
/** "10 of 12 pcs from C9 · +2 added" */
export const majorityText = (m: Majority) => `${m.n} of ${m.total} pcs from C${m.parent.cycle}${m.total > m.n ? ` · +${m.total - m.n} added` : ''}`;
