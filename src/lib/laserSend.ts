// Where the laser sends a lot, and the heights as the receiver reads them (0157). What is typed: lib/laserLot.ts (0179).
export type Dest = 'polish' | 'lab';

/** "3.10 → 2.50 mm" for one piece, "avg 3.10 → 2.50 mm" for several: what the receiver checks on the card */
export function heightText(items: { before?: number | null; after?: number | null }[]): string | null {
  const a = items.filter((x) => x.after != null); if (!a.length) return null;
  const avg = (v: number[]) => (v.reduce((x, y) => x + y, 0) / v.length).toFixed(2);
  const b = a.filter((x) => x.before != null);
  return `${a.length > 1 ? 'avg ' : ''}${b.length === a.length ? `${avg(b.map((x) => Number(x.before)))} → ` : ''}${avg(a.map((x) => Number(x.after)))} mm`;
}
