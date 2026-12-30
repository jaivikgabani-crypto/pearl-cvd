// A polish card that the laser filled in waves (0203, PR #184): what each wave brought, the card's totals, and what a typed total was weighed with.
export interface Wave { no: number; pcs: number; /** ct it arrived with; absent = not weighed */ ct?: number; at: string; /** the laser person, and who released it */ by?: string; ok_by?: string;
  /** pieces of it still on the card */ here: number; /** taken off again */ off?: boolean }

/** the waves that count, their pieces and ct (null = one of them was not weighed), and how many of them already went back */
export function waveTotals(waves: Wave[] = []) {
  const live = waves.filter((w) => !w.off);
  return { live, pcs: live.reduce((n, w) => n + w.pcs, 0), ct: live.length && live.every((w) => w.ct != null) ? live.reduce((n, w) => n + Number(w.ct), 0) : null, gone: live.reduce((n, w) => n + w.pcs - w.here, 0) };
}
/** a later wave can be taken off while every piece of it is still on the card */
export const mayTakeOff = (w: Wave) => !w.off && w.no > 1 && w.here === w.pcs;

/** which pieces a total ct and group photo are of */
export const pieceKey = (pieces: { cell_no: number }[]) => pieces.map((x) => x.cell_no).sort((a, b) => a - b).join();
/** they were typed for other pieces than the ones here now: they say nothing */
export const staleWeigh = (w: { for?: string; total: string; photos: unknown[] }, key: string) => !!w.for && w.for !== key && !!(w.total || w.photos.length);
