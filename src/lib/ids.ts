// Kodllin-compatible number formats. Real numbers are assigned by the server at sync;
// these helpers format/parse them and implement the "next free" rules so old and new numbers continue.
export const pad = (n: number, w: number) => String(n).padStart(w, '0');

export const batchNo = (machineCode: string, seq: number) => `${machineCode}/P${pad(seq, 5)}`;   // PE20/P00330
export const chocolateNo = (seq: number) => `CH_${seq}`;                                         // CH_527
export const barcode = (kind: 'seed' | 'block' | 'chocolate', seq: number) =>
  `${{ seed: 1, block: 3, chocolate: 5 }[kind]}${pad(seq, 9)}`;                                   // 3000003462

/** Next block number for a batch: `<batch>/Bn`, using the lowest free n (fills gaps). */
export function nextBlockNo(batch: string, existing: string[]): string {
  const used = new Set(existing.map((b) => b.match(new RegExp(`^${escape(batch)}/B(\\d+)$`))?.[1]).filter(Boolean).map(Number));
  let n = 1; while (used.has(n)) n++;
  return `${batch}/B${n}`;
}
/** Next child plate of a block: `<block>/n`, lowest free n. Parent keeps its number. */
export function nextChildNo(block: string, existing: string[]): string {
  const used = new Set(existing.map((b) => b.match(new RegExp(`^${escape(block)}/(\\d+)$`))?.[1]).filter(Boolean).map(Number));
  let n = 1; while (used.has(n)) n++;
  return `${block}/${n}`;
}
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export interface SizeBand { label: string; length: number; width: number; thicknessMin: number | null; thicknessMax: number | null }
/** Pick the size band for a piece from its height (e.g. 1.46 → 10/10/1.21-2.00), preferring the given L/W family. */
export function sizeBandForHeight(height: number, bands: SizeBand[], family = { length: 10, width: 10 }): SizeBand | undefined {
  const fits = (b: SizeBand) => b.thicknessMin != null && b.thicknessMax != null && b.thicknessMin < b.thicknessMax
    && height >= b.thicknessMin && height <= b.thicknessMax;
  return bands.find((b) => fits(b) && b.length === family.length && b.width === family.width) ?? bands.find(fits);
}
