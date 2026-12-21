// Back from polish (owner 21-12-2026): pure helpers for the lab receiver's card
/** a polish return's heights (owner 21-12-2026): average, range and how many pieces the polish person measured */
export function returnAvgHeight(pieces: { height?: number | null }[]): { avg: number | null; min: number | null; max: number | null; n: number } {
  const hs = pieces.map((p) => Number(p.height)).filter((h) => Number.isFinite(h) && h > 0);
  if (!hs.length) return { avg: null, min: null, max: null, n: 0 };
  return { avg: hs.reduce((a, b) => a + b, 0) / hs.length, min: Math.min(...hs), max: Math.max(...hs), n: hs.length };
}
