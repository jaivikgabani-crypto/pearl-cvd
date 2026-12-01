// Growth metrics, matching Kodllin's End Job formulas exactly (BUILD_PROMPT §3, KODLLIN_STUDY §5).
export interface CellHeights { start: number; final: number | null }
export interface CycleInput {
  startAt: Date; endAt: Date;
  cells: CellHeights[];
  inputWidths: number[];          // width of every input piece (mm)
  weightEntering: number;         // Σ input weights or input chocolate weight (ct)
  outputChocolateWeight: number;  // ct
}
export interface CycleMetrics {
  runHours: number; avgBatchHeight: number; avgGrowth: number; netHeight: number;
  avgGrowthRate: number; maxGrowthRate: number; minGrowthRate: number;
  maxSeedSize: number; mkbPct: number; weightEntering: number; netWeight: number;
}
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);

export function runHours(startAt: Date, endAt: Date): number {
  return r2((endAt.getTime() - startAt.getTime()) / 3_600_000);
}
export const growthRate = (netHeightMm: number, hours: number) => (hours > 0 ? (netHeightMm * 1000) / hours : 0);
export const mkb = (netHeightMm: number, maxSeedSizeMm: number) => (maxSeedSizeMm > 0 ? (netHeightMm * 100) / maxSeedSizeMm : 0);

export function cycleMetrics(c: CycleInput): CycleMetrics {
  const hours = runHours(c.startAt, c.endAt);
  const avgBatchHeight = mean(c.cells.map((x) => x.start));
  const finals = c.cells.map((x) => x.final).filter((v): v is number => v != null && v > 0);
  const avgGrowth = mean(finals);
  const netHeight = avgGrowth - avgBatchHeight;
  const maxFinal = finals.length ? Math.max(...finals) : 0;
  const minFinal = finals.length ? Math.min(...finals) : 0;
  const maxSeedSize = c.inputWidths.length ? Math.max(...c.inputWidths) : 0;
  return {
    runHours: hours,
    avgBatchHeight: r2(avgBatchHeight), avgGrowth: r2(avgGrowth), netHeight: r2(netHeight),
    avgGrowthRate: r2(growthRate(netHeight, hours)),
    maxGrowthRate: r2(growthRate(maxFinal - avgBatchHeight, hours)),
    minGrowthRate: r2(growthRate(minFinal - avgBatchHeight, hours)),
    maxSeedSize: r2(maxSeedSize), mkbPct: r2(mkb(netHeight, maxSeedSize)),
    weightEntering: c.weightEntering, netWeight: Math.round((c.outputChocolateWeight - c.weightEntering) * 1000) / 1000,
  };
}
