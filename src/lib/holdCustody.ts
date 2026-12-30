// Two-stage Hold handover (0204): what hold_custody() answers, and the words for stage 1 (proposed) against stage 2 (verified). Pure.
import type { HoldTag } from './hold';

export interface FreePiece { cell_id: string; piece_id: string; piece_type: 'block' | 'seed'; piece_no: string; batch_id: string; batch_no: string; cell_no: number | null;
  height: number | null; weight: number | null; decision: HoldTag | null; reason: string | null; packet_no: string | null }
export interface HandedPiece { cell_id: string; piece_no: string; piece_type: 'block' | 'seed'; batch_no: string; cell_no: number | null; height: number | null;
  proposed: HoldTag; proposed_why: string | null; final: HoldTag | null; final_why: string | null; packet_no: string | null }
export interface MadePacket { tag: HoldTag; box_id: string; box_no: string; name: string; pcs: number; ct: number; vault_no: string; vault_role: string; vault_name: string | null }
export interface Handover { id: string; status: 'pending' | 'verified' | 'cancelled'; proposed_at: string; proposed_by_id: string; proposed_by: string; proposed_ct: number; note: string | null;
  verified_at: string | null; verified_by: string | null; ok_ct: number | null; reject_ct: number | null; verify_note: string | null; packets: MadePacket[] | null;
  cancelled_at: string | null; cancelled_by: string | null; cancel_reason: string | null; pieces: HandedPiece[] }
export interface Custody { free: FreePiece[]; handovers: Handover[] }

export const splitOf = (tags: (HoldTag | null | undefined)[]) => ({ ok: tags.filter((t) => t === 'OK').length, reject: tags.filter((t) => t === 'REJECT').length });
export const splitText = (tags: (HoldTag | null | undefined)[]) => { const s = splitOf(tags); return `${s.ok} OK · ${s.reject} REJECT`; };
/** the pieces whose verdict is not what was proposed */
export const changedOf = <T extends { cell_id: string; proposed: HoldTag }>(pieces: T[], verdict: (p: T) => HoldTag) => pieces.filter((p) => verdict(p) !== p.proposed);
/** verified total minus proposed total, "+0.10" / "−0.10"; null when nothing differs to the label's 2 decimals or a weight is missing */
export function ctDiff(proposed: number, ok: number | null, reject: number | null, need: { ok: number; reject: number }): string | null {
  if ((need.ok && !(Number(ok) > 0)) || (need.reject && !(Number(reject) > 0))) return null;
  const d = Math.round(((need.ok ? Number(ok) : 0) + (need.reject ? Number(reject) : 0) - proposed) * 100) / 100;
  return d ? `${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(2)}` : null;
}
