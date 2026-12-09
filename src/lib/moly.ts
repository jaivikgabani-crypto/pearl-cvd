// Molies (owner 09-12-2026): the top moly is the flat one with the bigger diameter (the pieces sit on it); the bottom moly is
// smaller and usually has the groove. Kodllin numbers like "G/64/4/G/0.5(G45)/0003" are shown readably: Groove 64 × 4 · G45 · #3.
import type { Floor } from './floor';

export type Moly = Floor['molies'][number];

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
const trimNum = (v: unknown) => { const n = num(v); return n == null ? '?' : String(Number(n.toFixed(2))); };

export const isFlat = (m: Moly) => (m.kind ?? m.moly_no.split('/')[0] ?? '').toLowerCase().startsWith('f');
export const isGroove = (m: Moly) => (m.kind ?? m.moly_no.split('/')[0] ?? '').toLowerCase().startsWith('g');
export const grooveNo = (m: Moly) => m.moly_no.match(/\((G\d+(?:\.\d+)?)\)/i)?.[1]?.toUpperCase() ?? null;
/** the running number at the end of the Kodllin code: ".../0003" → 3 */
export const serial = (m: Moly) => { const s = m.moly_no.match(/(\d+)\s*$/)?.[1]; return s ? String(Number(s)) : null; };
export const diameter = (m: Moly) => num(m.diameter) ?? num(m.moly_no.split('/')[1]);
export const thickness = (m: Moly) => num(m.thickness) ?? num(m.moly_no.split('/')[2]);

/** Kodllin code parts: kind / diameter / thickness / ring width / button / number */
const seg = (m: Moly, i: number) => (m.moly_no.split('/')[i] ?? '').trim();
const isNum = (v: string) => /^\d+(\.\d+)?$/.test(v) && Number(v) > 0;
/** ring width (4th part) and button (5th part) when they are real numbers: molies of one size differ by these */
export const extras = (m: Moly) => [isNum(seg(m, 3)) ? `ring ${Number(seg(m, 3))}` : null, isNum(seg(m, 4)) ? `button ${Number(seg(m, 4))}` : null].filter(Boolean) as string[];
/** size group: "80 × 4" (flat), "64 × 4 · G45" or "80 × 5.5 · ring 2 · button 30" (groove) */
export const sizeOf = (m: Moly) => [`${trimNum(diameter(m))} × ${trimNum(thickness(m))}`, isGroove(m) ? grooveNo(m) : null, ...(isGroove(m) ? extras(m) : [])].filter(Boolean).join(' · ');
export const kindName = (m: Moly) => (isFlat(m) ? 'Flat' : isGroove(m) ? 'Groove' : 'Moly');
/** "Groove 64 × 4 · G45 · #3" */
export const molyName = (m: Moly) => `${kindName(m)} ${sizeOf(m)}${serial(m) ? ` · #${serial(m)}` : ''}`;

/** biggest diameter first, then thickness, groove no., number */
export const bySize = (a: Moly, b: Moly) => (diameter(b) ?? 0) - (diameter(a) ?? 0) || (thickness(a) ?? 0) - (thickness(b) ?? 0)
  || (grooveNo(a) ?? '').localeCompare(grooveNo(b) ?? '', 'en', { numeric: true }) || Number(serial(a) ?? 0) - Number(serial(b) ?? 0);

/** the stacking as written on paper, top first: "80*4(F) & 64*4*0.5(G45)" */
export function stackText(topFirst: Moly[]): string {
  return topFirst.map((m) => {
    const d = trimNum(diameter(m)), t = trimNum(thickness(m));
    if (isFlat(m)) return `${d}*${t}(F)`;
    const b = m.button && !/^(no|0|f)$/i.test(m.button.trim()) ? `*${m.button.replace(/\(.*\)/, '').trim()}` : '';
    return `${d}*${t}${b}(${grooveNo(m) ?? 'G'})`;
  }).join(' & ');
}

/** a soft check: top should be the flat, bigger one */
export function stackWarning(top: Moly | null, bottom: Moly | null): string | null {
  if (!top || !bottom) return null;
  if (isGroove(top) && isFlat(bottom)) return 'The top moly is usually the flat one and the bottom the groove.';
  if ((diameter(top) ?? 0) < (diameter(bottom) ?? 0)) return 'The top moly is usually the bigger one.';
  return null;
}
