// Make a batch and the vault boxes (owner 28-12-2026, 0190): nothing from Hold for Laser or the Laser Box; a piece from the Rejection Box only
// as a confirmed trial run. The server refuses it in any case; this hides it and asks first.
import { useMemo } from 'react';
import type { BoxRole } from './boxRole';
import type { Pieces } from './floor';
import { type PBox, useBoxBoard } from './packets';
import { trialRejects } from './trialReject';

/** piece id → the role of the vault box it is in, through its packet too */
export function rolesOfPieces(board: PBox[] | null): Map<string, BoxRole> {
  const byNo = new Map((board ?? []).map((b) => [b.box_no, b.role ?? null])); const m = new Map<string, BoxRole>();
  for (const b of board ?? []) { const role = b.purpose === 'packet' ? byNo.get(b.in_box_no ?? '') : b.role; if (role) for (const i of [...b.items, ...(b.seeds ?? [])]) m.set(i.id, role); }
  return m;
}
const atLaser = (r: BoxRole | undefined) => r === 'hold_laser' || r === 'laser';
export function batchable(pieces: Pieces | null, roles: Map<string, BoxRole>) {
  if (!pieces) return { pieces, held: 0 };
  const free = { ...pieces, seeds: pieces.seeds.filter((r) => !atLaser(roles.get(r[0]))), blocks: pieces.blocks.filter((r) => !atLaser(roles.get(r[0]))) };
  return { pieces: free, held: pieces.seeds.length + pieces.blocks.length - free.seeds.length - free.blocks.length };
}
export const TRIAL_FROM_REJECT = 'Trial run (from Rejection Box)';
export function useBatchBoxes(pieces: Pieces | null) {
  const board = useBoxBoard();
  return useMemo(() => { const roles = rolesOfPieces(board); const trial = trialRejects(pieces); return { ...batchable(pieces, roles), fromReject: (id: string | null | undefined) => !!id && (roles.get(id) === 'reject' || trial.has(id)) }; }, [pieces, board]);
}
