// The entering weight of a lot going to the laser or to polish (0193): compulsory, the server refuses without it.
// Filled in only when exactly known; a part of a lot weighed together, or an unweighed piece, is typed from the scale.
import { weigh, type Weighed } from '@/lib/facts';

/** what was typed, as a weight; null = not a positive number */
export const ctValue = (s: string | null | undefined) => { const v = Number(String(s ?? '').trim()); return Number.isFinite(v) && v > 0 ? Math.round(v * 1e4) / 1e4 : null; };

/** `whole` = the weight of a whole batch, given only when every one of its pieces is picked */
export function knownCt(lots: Weighed[], whole?: number | string | null): string {
  if (Number(whole) > 0) return String(Math.round(Number(whole) * 1e4) / 1e4);
  const w = weigh(lots); return lots.length && w.ct && !w.missing && !w.about ? String(w.ct) : '';
}

/** a typed weight more than 5% from what the pieces add up to: a warning, the scale decides */
export function ctCheck(typed: string, known: string): string | null {
  const v = ctValue(typed), k = ctValue(known);
  return v && k && Math.abs(v - k) / k > 0.05 ? `Calculated ${k} ct: check the scale` : null;
}

/** a typed value belongs to the pieces it was weighed with: another list, another reading */
export const lotKey = (ids: string[]) => [...ids].sort().join(',');
export const ctFor = (typed: { key: string; v: string } | undefined, key: string, known: string) => (typed && typed.key === key ? typed.v : known);
