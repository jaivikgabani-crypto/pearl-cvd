// What a lot's 62 × 28.9 mm label says (owner 26-12-2026): chocolate, blocks and seeds are told apart from arm's length. Pure rules, drawn by components/labels/LotLabel.tsx.
import type { Box } from './boxView';
import { ct, inPkt, sizeText, tagOf } from './boxView';
import { slipDate } from './labels';

export type LotKind = 'chocolate' | 'blocks' | 'seeds' | 'mixed';
export type Stat = { label: string; value: string; unit?: string };
export const lotKind = (blocks: number, seeds: number): LotKind => (!seeds ? 'blocks' : blocks ? 'mixed' : 'seeds');
/** "CH · PE12-TR01 · C1" → "PE12 · TR01 · C1": the label's colour block says what it is already. A number (PKT-41) stays */
export const runWords = (code: string) => code.replace(/^(CH|PK) · /, '').replace(/^(PE\d+)-/, '$1 · ');
/** the same in one short piece, under the QR: "PE12-TR01 C1" */
export const runTight = (code: string) => code.replace(/^(CH|PK) · /, '').replace(/ · /g, ' ');

const mean = (v: (number | null | undefined)[]) => { const h = v.map(Number).filter((x) => x > 0); return h.length ? h.reduce((a, b) => a + b, 0) / h.length : null; };
/** pieces, average height, weight. Seeds are measured in µm (the laser's unit), with mm beside it; a mixed packet gives the height of its blocks */
export function lotStats(kind: LotKind, n: { pcs: number | null; blocks?: number; seeds?: number }, mm: number | null, carats: number | null): [Stat, Stat, Stat] {
  const pcs: Stat = kind === 'mixed' ? { label: 'BLOCKS + SEEDS', value: `${n.blocks} + ${n.seeds}` } : { label: kind === 'chocolate' ? 'PCS' : kind === 'seeds' ? 'SEEDS' : 'BLOCKS', value: n.pcs == null ? '—' : String(n.pcs) };
  const ht: Stat = mm == null ? { label: 'AVG HT', value: '—' } : kind === 'seeds' ? { label: `AVG HT · ${mm.toFixed(2)} mm`, value: String(Math.round(mm * 1000)), unit: 'µm' } : { label: kind === 'mixed' ? 'AVG HT BLOCKS' : 'AVG HT', value: mm.toFixed(2), unit: 'mm' };
  return [pcs, ht, { label: 'WEIGHT', value: carats == null ? '—' : carats.toFixed(2), unit: 'ct' }];
}
/** everything on the label of a packet in stock */
export function packetLot(b: Box, from: string | null) {
  const blocks = b.items.length, seeds = b.seeds?.length ?? 0; const kind = lotKind(blocks, seeds); const all = inPkt(b); const main = kind === 'mixed' ? b.items : all;
  const sizes = [...new Set(all.map((i) => sizeText(i.length, i.width)).filter(Boolean))]; const lots = new Set(all.filter((i) => i.run || i.machine).map((i) => `${i.machine}|${i.run}`)).size;
  return { kind, lots, tag: tagOf(b), stats: lotStats(kind, { pcs: all.length, blocks, seeds }, mean(main.map((i) => i.height)), ct(all)),
    spec: [b.created_at ? slipDate(b.created_at) : null, sizes.length ? `${sizes.length > 2 ? `${sizes.length} sizes` : sizes.join(', ')}${sizes.length > 2 ? '' : ' mm'}` : null, from ? `From ${from}` : null].filter(Boolean).join(' · ') };
}
