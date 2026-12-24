// OK / REJECT (owner 24-12-2026): asked only when a piece is held from a batch; a held piece is one or the other.
// It is the start of the hold reason ("REJECT · crack"), so every hold path carries it as it is (0164 batch_cells.hold_decision reads it).
import { packetTag } from './packets';

export type HoldTag = 'OK' | 'REJECT';
export const holdText = (tag: HoldTag, why?: string | null) => [tag, why?.trim()].filter(Boolean).join(' · ');
/** "REJECT · crack" → { tag: 'REJECT', why: 'crack' }; an old reason without a choice has tag null */
export const holdParts = (reason: string | null | undefined): { tag: HoldTag | null; why: string } => {
  const tag = packetTag(reason); const s = reason ?? '';
  return { tag, why: tag ? s.trimStart().slice(tag.length).replace(/^[\s·:,-]+/, '') : s };
};
/** REJECT / OK of a packet: what its held pieces were decided as, when they all agree; without any choice, the start of its name */
export const packetHoldTag = (name: string | null | undefined, holds: (string | null | undefined)[]): HoldTag | null => {
  const set = new Set(holds.filter(Boolean));
  return !set.size ? packetTag(name) : set.size === 1 && holds.every(Boolean) ? (holds[0] as HoldTag) : null;
};
/** where a held piece belongs: "PE08/P00344" (machine / batch), the machine not twice when the batch number already has it (0165) */
export const holdPlace = (w: { job?: string | null; who?: string | null }): string => (w.job && w.who && !w.job.includes('/') ? `${w.who}/${w.job}` : w.job ?? w.who ?? 'batch');
