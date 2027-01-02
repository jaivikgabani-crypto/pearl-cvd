// What a lot's 62 × 28.9 mm label says (owner 26-12-2026): chocolate, blocks and seeds are told apart from arm's length. Pure rules, drawn by components/labels/LotLabel.tsx.
import { boxTitle, knownBox } from './boxRole';
import type { Box } from './boxView';
import { inPkt, sizeText, tagOf } from './boxView';
import { ctStats } from './facts';
import { slipDate } from './labels';

export type LotKind = 'chocolate' | 'blocks' | 'seeds' | 'mixed';
export type Stat = { value: string; unit: string };
export const lotKind = (blocks: number, seeds: number): LotKind => (!seeds ? 'blocks' : blocks ? 'mixed' : 'seeds');
/** "CH · PE12-TR01 · C1" → "PE12 · TR01 · C1": the label's colour block says what it is already. A number (PKT-41) stays */
export const runWords = (code: string) => code.replace(/^(CH|PK) · /, '').replace(/^(PE\d+(?:\/PE\d+)*)-/, '$1 · ');
/** the same in one short piece, under the QR: "PE12-TR01 C1" */
export const runTight = (code: string) => code.replace(/^(CH|PK) · /, '').replace(/ · /g, ' ');

const mean = (v: (number | null | undefined)[]) => { const h = v.map(Number).filter((x) => x > 0); return h.length ? h.reduce((a, b) => a + b, 0) / h.length : null; };
/** pieces, average height, weight, each with its unit and no word over it. Seeds are measured in µm (the laser's unit); a mixed packet gives the height of its blocks */
export function lotStats(kind: LotKind, n: { pcs: number | null; blocks?: number; seeds?: number }, mm: number | null, carats: number | null, about = false): Stat[] {
  return [...(kind === 'mixed' ? [{ value: String(n.blocks), unit: 'pcs' }, { value: String(n.seeds), unit: 'sd' }] : [{ value: n.pcs == null ? '—' : String(n.pcs), unit: kind === 'seeds' ? 'sd' : 'pcs' }]),
    mm == null ? { value: '—', unit: 'mm' } : kind === 'seeds' ? { value: String(Math.round(mm * 1000)), unit: 'µm' } : { value: mm.toFixed(2), unit: 'mm' }, { value: carats == null ? '—' : `${about ? '≈' : ''}${carats.toFixed(2)}`, unit: 'ct' }];
}
/** "26/12 · 197h · 9.8 µm/h": seed-down day, run hours, growth rate at the end of a cycle */
export const runLine = (sd: string | null, hours: number | null, rate: number | null) => [sd ? slipDate(sd).slice(0, 5) : null, hours == null ? null : `${Math.round(hours)}h`, rate == null ? null : `${Number(rate).toFixed(1)} µm/h`].filter(Boolean).join(' · ') || '—';
/** everything on the label of a packet in stock */
export function packetLot(b: Box, from: string | null) {
  const blocks = b.items.length, seeds = b.seeds?.length ?? 0; const kind = lotKind(blocks, seeds); const all = inPkt(b); const main = kind === 'mixed' ? b.items : all; const w = ctStats(all);
  const sizes = [...new Set(all.map((i) => sizeText(i.length, i.width)).filter(Boolean))]; const lots = new Set(all.filter((i) => i.run || i.machine).map((i) => `${i.machine}|${i.run}`)).size;
  // a held packet ends on "REJECT · 31/12/26" (owner 31-12-2026): no box name, no sizes
  const tag = tagOf(b), date = b.created_at ? slipDate(b.created_at) : null;
  return { kind, lots, held: !!tag, lead: tag ?? (b.in_box_no ? boxTitle(knownBox(b.in_box_no)) : null), stats: lotStats(kind, { pcs: all.length, blocks, seeds }, mean(main.map((i) => i.height)), w.ct == null ? null : Number(w.ct), w.about),
    spec: tag ? date ?? '' : [date, sizes.length ? `${sizes.length > 2 ? `${sizes.length} sizes` : sizes.join(', ')}${sizes.length > 2 ? '' : ' mm'}` : null, from ? `From ${from}` : null].filter(Boolean).join(' · ') };
}

/** one piece on /labels, on the same label as a packet (02-01-2027). `code` = its Pearl Exim code; `cycle` is said when the code does not */
export function pieceLot(it: { no: string; pcs?: number | null; weight?: number | string | null; height?: number | string | null; length?: number | string | null; width?: number | string | null; color?: string | null; packet?: string | null; tag?: string | null }, code: string, cycle: number | null) {
  const n = (v: unknown) => (Number(v) > 0 ? Number(v) : null);
  const kind: LotKind = /^CH_/i.test(it.no) ? 'chocolate' : /^S/i.test(it.no) ? 'seeds' : 'blocks';
  const size = sizeText(n(it.length), n(it.width)); const colour = it.color && it.color.toUpperCase() !== 'WHITE' ? it.color.toUpperCase() : null;
  const run = runWords(code);
  return { kind, run: cycle != null && !/\bC\d/.test(run) ? `${run} · C${cycle}` : run, stats: lotStats(kind, { pcs: kind === 'chocolate' ? it.pcs ?? null : 1 }, n(it.height), n(it.weight)),
    lead: it.tag ?? null, spec: [it.packet, size ? `${size} mm` : null, colour].filter(Boolean).join(' · ') };
}
