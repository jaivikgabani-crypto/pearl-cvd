// Two-stage Hold handover (0204): what hold_custody() answers, and the words for stage 1 (proposed) against stage 2 (verified). Pure.
import { type HoldTag, holdParts } from './hold';
import { batchCode, runFrom } from './peCode';

/** what a piece was held AFTER (hold_ran): the last finished cycle it grew in; cycle null = held before its first cycle */
export interface Ran { machine: string | null; first_machine: string | null; run: string | null; cycle: number | null; trial?: boolean }
export interface HeldFact { ran: Ran | null; height: number | null; why: string | null }
/** "PE27 · DEC 04 · C3"; null when no run is known */
export const ranName = (r: Ran | null | undefined, cycle = true): string | null =>
  r && (r.machine || r.run) ? batchCode(r.machine, runFrom(r.first_machine, r.run), { cycle: cycle ? r.cycle : null, trial: r.trial }) || null : null;
const mixedName = (rans: (Ran | null)[]) => { const max = Math.max(0, ...rans.map((r) => r?.cycle ?? 0)); return max ? `Mixed · max C${max}` : 'Mixed'; };
/** the line of a lot on its label: its one run and cycle, or "Mixed · max C3" */
export function lotRun(facts: { ran: Ran | null }[]): string | null {
  const names = [...new Set(facts.map((f) => ranName(f.ran)))];
  return !names.length || (names.length === 1 && !names[0]) ? null : names.length === 1 ? names[0] : mixedName(facts.map((f) => f.ran));
}
/** on a card: "PE27 · DEC 04 · Held after C3 at 2.25 mm" (a range when the heights differ), or "Mixed · max C3" */
export function heldAfter(facts: { ran: Ran | null; height: number | null }[]): string | null {
  const names = [...new Set(facts.map((f) => ranName(f.ran)))];
  if (!names.length || (names.length === 1 && !names[0])) return null;
  if (names.length > 1) return mixedName(facts.map((f) => f.ran));
  const r = facts[0].ran!; const h = facts.map((f) => Number(f.height)).filter((x) => x > 0); const lo = Math.min(...h).toFixed(2), hi = Math.max(...h).toFixed(2);
  return `${ranName(r, false)} · Held ${r.cycle ? `after C${r.cycle}` : 'before C1'}${h.length ? ` at ${lo === hi ? lo : `${lo}–${hi}`} mm` : ''}`;
}
/** "Reason: crack, thin": each once, cut at a word when long; null when nothing was written */
export function reasonLine(why: (string | null | undefined)[], max = 38): string | null {
  const seen = new Map<string, string>(); for (const w of why) { const t = w?.replace(/\s+/g, ' ').trim(); if (t && !seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t); }
  let s = [...seen.values()].join(', '); if (!s) return null;
  if (s.length > max) s = `${s.slice(0, max - 1).replace(/[\s,]+\S*$/, '') || s.slice(0, max - 1)}…`;
  return `Reason: ${s}`;
}
/** a handed piece's reason as it stands after both stages */
export const whyOf = (p: { proposed_why: string | null; final_why: string | null }) => p.final_why ?? p.proposed_why;
export const freeWhy = (p: { reason: string | null }) => holdParts(p.reason).why || null;

export interface FreePiece { cell_id: string; piece_id: string; piece_type: 'block' | 'seed'; piece_no: string; batch_id: string; batch_no: string; cell_no: number | null;
  height: number | null; weight: number | null; decision: HoldTag | null; reason: string | null; packet_no: string | null; ran: Ran | null }
export interface HandedPiece { cell_id: string; piece_no: string; piece_type: 'block' | 'seed'; batch_no: string; cell_no: number | null; height: number | null; /** measured at stage 2, OK pieces (0211) */ final_height?: number | null;
  proposed: HoldTag; proposed_why: string | null; final: HoldTag | null; final_why: string | null; packet_no: string | null; ran: Ran | null }
export interface MadePacket { tag: HoldTag; box_id: string; box_no: string; name: string; pcs: number; ct: number; vault_no: string; vault_role: string; vault_name: string | null }
export interface Handover { id: string; status: 'pending' | 'verified' | 'cancelled'; proposed_at: string; proposed_by_id: string; proposed_by: string; proposed_ct: number; note: string | null;
  verified_at: string | null; verified_by: string | null; ok_ct: number | null; reject_ct: number | null; verify_note: string | null; packets: MadePacket[] | null;
  cancelled_at: string | null; cancelled_by: string | null; cancel_reason: string | null; pieces: HandedPiece[] }
export interface Custody { free: FreePiece[]; handovers: Handover[] }

/** the height box of an OK piece at stage 2: what was typed, else the height it is known at; mm, 0–100 */
export const heightText = (typed: string | undefined, known: number | null) => typed ?? (known ? Number(known).toFixed(2) : '');
export const heightOk = (t: string) => Number(t) > 0 && Number(t) <= 100;
/** what hold.audit is sent: every piece's verdict, and the OK pieces' measured height */
export const verdicts = <T extends { cell_id: string; height: number | null }>(pieces: T[], tag: (p: T) => HoldTag | null, typed: Record<string, string>) =>
  pieces.map((p) => ({ cell_id: p.cell_id, tag: tag(p), ...(tag(p) === 'OK' ? { height: Number(heightText(typed[p.cell_id], p.height)) } : {}) }));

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

/** the free pieces by run and cycle (by batch when no run is known), the newest held first; `heldAt` = piece id → when it was held (without it: the newest batch first) */
export function byRun(list: FreePiece[], heldAt: Record<string, string> = {}): { key: string; run: string | null; batch: string; pieces: FreePiece[] }[] {
  const m = new Map<string, FreePiece[]>(); for (const p of list) { const k = ranName(p.ran) ?? p.batch_no; m.set(k, [...(m.get(k) ?? []), p]); }
  const at = (ps: FreePiece[]) => ps.map((p) => heldAt[p.piece_id] ?? '').sort().pop()!;
  const batch = (ps: FreePiece[]) => ps.map((p) => p.batch_no).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0];
  return [...m].map(([key, pieces]) => ({ key, run: ranName(pieces[0].ran), batch: pieces[0].batch_no, pieces }))
    .sort((a, b) => at(b.pieces).localeCompare(at(a.pieces)) || batch(b.pieces).localeCompare(batch(a.pieces), undefined, { numeric: true }) || b.key.localeCompare(a.key, undefined, { numeric: true }));
}
