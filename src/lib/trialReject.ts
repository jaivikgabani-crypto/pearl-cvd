// What came out of a trial run is REJECT again (owner 01-01-2027, 0209): never listed for the laser or polish, asked for again before a batch.
// The server works it out (floor_pieces().trial_reject) and refuses it in any case; this only marks it. Before 0209 the list is empty.
import type { Pieces } from './floor';

export const trialRejects = (pieces: Pieces | null): Set<string> => new Set(pieces?.trial_reject ?? []);
export const trialRejectNote = (n: number) => `${n === 1 ? '1 trial-run piece is' : `${n} trial-run pieces are`} REJECT: not listed here. An Admin or the Owner releases ${n === 1 ? 'it' : 'them'} on Hold pieces.`;
/** the pieces without those: the stock offered to the laser and to polish */
export function withoutTrialRejects(pieces: Pieces | null): { pieces: Pieces | null; n: number } {
  const bad = trialRejects(pieces); if (!pieces || !bad.size) return { pieces, n: 0 };
  const ok = (r: { 0: string }) => !bad.has(r[0]); const finished = pieces.finished ?? [];
  const free = { ...pieces, seeds: pieces.seeds.filter(ok), blocks: pieces.blocks.filter(ok), finished: finished.filter(ok) };
  return { pieces: free, n: pieces.seeds.length + pieces.blocks.length + finished.length - free.seeds.length - free.blocks.length - free.finished.length };
}
