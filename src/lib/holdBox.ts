// Where a held piece lies and where its decision sends it (/hold, owner 28-12-2026): OK → OK Box, REJECT → Rejection Box.
// The box of a piece is read from box_board: the vault box it lies in, or the one its packet lies in.
import { boxTitle, type BoxRole } from './boxRole';
import { type Box, inPkt, isPkt } from './boxView';
import type { HoldTag } from './hold';

export const HOLD_ROLE: Record<HoldTag, BoxRole> = { OK: 'ok', REJECT: 'reject' };
/** the vault box of this piece; null = in no box (also: in a packet that waits for one) */
export function vaultBoxOf(boxes: Box[], pieceId: string): Box | null {
  const at = boxes.find((b) => inPkt(b).some((i) => i.id === pieceId));
  return !at ? null : !isPkt(at) ? at : boxes.find((b) => !isPkt(b) && b.id === at.in_box_id) ?? null;
}
/** the box a decision sends a piece to */
export const boxFor = (boxes: Box[], d: HoldTag) => boxes.find((b) => !isPkt(b) && b.role === HOLD_ROLE[d]) ?? null;
/** of these pieces, those lying in the box of the other decision: they move when the decision changes to `d` */
export const toMove = <T extends { piece_id: string }>(boxes: Box[], pieces: T[], d: HoldTag): T[] =>
  pieces.filter((p) => vaultBoxOf(boxes, p.piece_id)?.role === HOLD_ROLE[d === 'OK' ? 'REJECT' : 'OK']);
export const boxTone = (b: Box | null) => (b?.role === 'ok' ? 'green' : b?.role === 'reject' ? 'red' : 'neutral');
export const boxSays = (b: Box | null) => (b ? `In ${boxTitle(b)}` : 'Not in box yet');
