// "32 pcs · avg H 4.52 mm · 131.10 ct · BOX-1": one order and one way to say it on every card. "—" = not known, so nothing is left out unseen.
export const avgOf = (v: (number | string | null | undefined)[]) => { const h = v.map(Number).filter((x) => Number.isFinite(x) && x > 0); return h.length ? h.reduce((a, b) => a + b, 0) / h.length : null; };
export const sumOf = (v: (number | string | null | undefined)[]) => { const w = v.map(Number).filter((x) => Number.isFinite(x) && x > 0); return w.length && w.length === v.length ? w.reduce((a, b) => a + b, 0) : null; };
export const f2 = (v: number | string | null | undefined) => (v == null || !(Number(v) > 0) ? '—' : Number(v).toFixed(2));
/** the three numbers of a lot; null = not known */
export interface Stats { pcs: number | null; h: number | string | null; ct: number | string | null; /** "1.20–1.45": shown instead of the average when the pieces differ (boxes) */ range?: string | null }
export function factsText(o: { pcs?: number | null; /** a single piece: "H", and no count */ one?: boolean; h?: number | string | null; ct?: number | string | null; where?: string | null }): string {
  return [o.one ? null : `${o.pcs ?? '—'} ${o.pcs === 1 ? 'pc' : 'pcs'}`, `${o.one ? '' : 'avg '}H ${f2(o.h)} mm`, `${f2(o.ct)} ct`, o.where].filter(Boolean).join(' · ');
}
