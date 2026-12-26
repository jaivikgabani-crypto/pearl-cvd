// "32 pcs · avg H 4.52 mm · 131.10 ct · BOX-1": one order and one way to say it on every card. "—" = not known, so nothing is left out unseen.
export const avgOf = (v: (number | string | null | undefined)[]) => { const h = v.map(Number).filter((x) => Number.isFinite(x) && x > 0); return h.length ? h.reduce((a, b) => a + b, 0) / h.length : null; };
export const sumOf = (v: (number | string | null | undefined)[]) => { const w = v.map(Number).filter((x) => Number.isFinite(x) && x > 0); return w.length && w.length === v.length ? w.reduce((a, b) => a + b, 0) : null; };
export const f2 = (v: number | string | null | undefined) => (v == null || !(Number(v) > 0) ? '—' : Number(v).toFixed(2));
/** the three numbers of a lot; null = not known */
export interface Stats { pcs: number | null; h: number | string | null; ct: number | string | null; /** "1.20–1.45": shown instead of the average when the pieces differ (boxes) */ range?: string | null; /** ct is a share of a lot weighed together (0178): shown with "≈" */ about?: boolean }
/** a piece and its weight: its own ct, or the lot it was weighed with (0178): the total is known, its own share is a guess */
export interface Weighed { weight?: number | string | null; lot?: { id: string; ct: number; pcs: number; part: number } | null }
export interface Ct { /** null = nothing is known */ ct: number | null; about: boolean; /** pieces of unknown weight, not in `ct` */ missing: number }
/** the weight of any pieces, the same rule as pieces_ct() in SQL: a lot that is all here counts its total, a part of it its share (about). Rounded half-up to 0.01 ct (142.205 → 142.21) */
export function weigh(items: Weighed[]): Ct {
  const lots = new Map<string, { n: number; part: number; lot: NonNullable<Weighed['lot']> }>(); let sum = 0, known = 0, missing = 0;
  for (const i of items) {
    if (i.lot) { const l = lots.get(i.lot.id) ?? { n: 0, part: 0, lot: i.lot }; l.n += 1; l.part += Number(i.lot.part); lots.set(i.lot.id, l); known += 1; }
    else if (Number(i.weight) > 0) { sum += Number(i.weight); known += 1; } else missing += 1;
  }
  let about = false; for (const l of lots.values()) { const all = l.n >= Number(l.lot.pcs); if (!all) about = true; sum += all ? Number(l.lot.ct) : l.part; }
  return { ct: known ? Math.round(sum * 100 + 1e-6) / 100 : null, about, missing };
}
/** "150.52 ct" · "≈ 66.41 ct" · "12.30 ct + 3 not weighed" · "not weighed" */
export const ctText = (w: Ct) => (w.ct == null ? 'not weighed' : `${w.about ? '≈ ' : ''}${w.ct.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ct${w.missing ? ` + ${w.missing} not weighed` : ''}`);
/** for a card or a label: a total only when it is the total of every piece */
export const ctStats = (items: Weighed[]): Pick<Stats, 'ct' | 'about'> => { const w = weigh(items); return w.missing ? { ct: null } : { ct: w.ct, ...(w.about ? { about: true } : {}) }; };
/** the figure alone: "4.43", "≈ 4.43" for a piece that was weighed with others, "–" */
export const ctNum = (items: Weighed[]) => { const w = weigh(items); return w.ct == null ? '–' : `${w.about ? '≈ ' : ''}${w.ct.toFixed(2)}`; };
export function factsText(o: { pcs?: number | null; /** a single piece: "H", and no count */ one?: boolean; h?: number | string | null; ct?: number | string | null; about?: boolean; where?: string | null }): string {
  return [o.one ? null : `${o.pcs ?? '—'} ${o.pcs === 1 ? 'pc' : 'pcs'}`, `${o.one ? '' : 'avg '}H ${f2(o.h)} mm`, `${o.about ? '≈ ' : ''}${f2(o.ct)} ct`, o.where].filter(Boolean).join(' · ');
}
