// What a lot card shows (owner 24-12-2026): its type, the piece breakdown, the three numbers and how late it is. Drawn by components/LotCard.tsx.
import { f2, type Stats } from './facts';
import type { Batch } from './floor';
import type { Lot, LotPiece } from './lot';

export type CardKind = 'chocolate' | 'packet' | 'blocks' | 'seeds' | 'mixed' | 'batch';
/** all seeds = seeds; anything else separated = blocks */
export const looseKind = (types: (string | null | undefined)[]): 'blocks' | 'seeds' => (types.length && types.every((t) => t === 'seed') ? 'seeds' : 'blocks');
/** what is polished leads at polish (owner 26-12-2026, replaces "packet at polish" of 25-12): blocks, seeds or both; the packet is a pill beside it */
export const pieceKind = (types: (string | null | undefined)[]): CardKind => (types.length && types.every((t) => t === 'chocolate') ? 'chocolate' : types.includes('seed') && types.includes('block') ? 'mixed' : looseKind(types));
/** a packet is a packet everywhere else */
export function cardKind(lot: Lot | null, pieces: Pick<LotPiece, 'type'>[]): CardKind {
  if (lot?.own.kind === 'chocolate') return 'chocolate';
  return lot?.own.kind === 'packet' ? 'packet' : looseKind(pieces.map((p) => p.type));
}
/** The breakdown pills. One lot: "9 blocks" / "2 of 4 blocks" (a packet). Several: every lot says its own count, so they add up to PCS:
 *  "This packet: 2 blocks" + "+1 batch: 2 blocks" = 4 (it said "2 blocks" over "4 pcs"). */
export function lotChips(l: Lot | null, kind?: CardKind): string[] {
  if (!l) return []; if (kind && kind !== 'packet' && l.own.kind === 'packet' && !l.own.of && !l.rest.length && !l.own.words.includes('+')) return [];   // "BLOCKS" and the pieces are on the card already
  const { own, rest } = l; const packed = own.kind === 'packet' || own.kind === 'batch';
  const mine = own.of ? `${own.n} of ${own.of} ${own.words.includes('+') ? 'pieces' : own.words.replace(/^\d+ /, '').replace(/s?$/, 's')}` : own.words;
  return [packed && rest.length ? `This ${own.kind}: ${mine}` : own.kind === 'packet' ? mine : null,
    ...rest.map((r) => (r.kind === 'packet' || r.kind === 'batch' ? `+${r.groups} ${r.kind === 'batch' && r.groups > 1 ? 'batches' : `${r.kind}${r.groups > 1 ? 's' : ''}`}: ${r.words}` : `+${r.words}`))].filter((x): x is string => !!x);
}
export interface StatCell { label: string; unit: string | null; value: string }
/** chocolate: pieces · height · weight; everything else: pieces · weight · height */
export function statCells(kind: CardKind, s: Stats): StatCell[] {
  const h: StatCell = { label: s.pcs === 1 || s.range ? 'Height' : 'Avg height', unit: 'mm', value: s.range ?? f2(s.h) }, pcs: StatCell = { label: 'Pcs', unit: null, value: s.pcs == null ? '—' : String(s.pcs) };
  const ct = `${s.about ? '≈ ' : ''}${f2(s.ct)}`;
  return kind === 'chocolate' ? [pcs, h, { label: 'Weight', unit: 'ct', value: ct }] : [pcs, { label: 'Total wt', unit: 'ct', value: ct }, h];
}
/** past the limit = amber, past twice the limit = red; no limit = never late */
export const ageTone = (h: number | null, limit?: number): 'calm' | 'amber' | 'red' => (h == null || !limit || h <= limit ? 'calm' : h > limit * 2 ? 'red' : 'amber');
/** "Growth side" · "9 × growth side", "1 × both sides" */
export const sideChips = (sides?: string | null) => (sides && /side/i.test(sides) ? sides.split(', ') : []);
const FACING = 'Same Ht Facing';
export const facedBy = (processes?: string[] | null) => !!processes?.includes(FACING);
/** the batch was faced at the laser after its last cycle */
export const facedBatch = (b: Pick<Batch, 'last_cycle' | 'route'>) => !!b.last_cycle?.chocolate?.faced || !!b.route?.steps.some((s) => s.dept === 'laser' && s.back_at && s.what.includes(FACING));
