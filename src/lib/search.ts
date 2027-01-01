// Instant search over what is on the phone (owner 31-12-2026): "58" finds PKT-58 and PKT-58-A; a run (PE06, SEP 01), a piece or job number
// (B21140, S20545, LJ/0073, PJ/0037), a piece count (29), carats (3.36, 112.75) or a height (4.80). Pure.
import { batchText, nameMatch } from './batchName';
import type { Batch } from './floor';
import type { ChocRow, LaserJob } from './laser';
import { numMatch } from './numMatch';
import type { PolishJob } from './polish';

export interface Findable { /** every name it goes by: Pearl Exim code, DB numbers, run */ texts: (string | null | undefined)[]; pcs?: number | null; ct?: number | null; h?: (number | string | null | undefined)[] }

const flat = (s: string) => s.toLowerCase().replace(/[\s·/_-]/g, '');
/** 0 = not found; higher is closer: 3 its number or name, 2 the piece count, 1 carats or a height */
export function rank(q: string, f: Findable): number {
  const t = q.trim(); if (!t) return 1;
  const texts = f.texts.filter((x): x is string => !!x);
  if (/^\d+$/.test(t)) {
    const n = new RegExp(`(^|\\D)0*${Number(t)}(?!\\d|\\.\\d)`);
    if (texts.some((x) => n.test(x))) return 3;
    if (f.pcs === Number(t)) return 2;
    return numMatch(t, f.ct, ...(f.h ?? [])) ? 1 : 0;
  }
  if (/^\d*\.?\d+\.?\d*\s*(ct|cts|mm)?$/i.test(t)) return numMatch(t, ...(/mm$/i.test(t) ? [] : [f.ct]), ...(/cts?$/i.test(t) ? [] : f.h ?? [])) ? 1 : 0;
  const k = flat(t);
  return (k && texts.some((x) => flat(x).includes(k))) || nameMatch(t, ...texts) ? 3 : 0;
}
/** the ones found, closest first, the order of the list kept among equals */
export function findIn<T>(q: string, list: T[], of: (x: T) => Findable): T[] {
  if (!q.trim()) return list;
  return list.map((x) => ({ x, r: rank(q, of(x)) })).filter((e) => e.r > 0).sort((a, b) => b.r - a.r).map((e) => e.x);
}
export const meanOf = (v: (number | string | null | undefined)[]) => { const n = v.map(Number).filter((x) => x > 0); return n.length ? n.reduce((a, b) => a + b, 0) / n.length : null; };

export const jobFind = (j: LaserJob): Findable => { const left = j.inputs.filter((i) => i.status === 'pending');
  return { texts: [j.job_no, ...left.flatMap((i) => [i.piece_no, i.code, i.batch_no, i.packet, batchText(i.machine, i.run)])], pcs: left.length, ct: j.input_weight, h: [meanOf(left.map((i) => i.height))] }; };
export const chocFind = (c: ChocRow): Findable => ({ texts: [c[1], c[2], c[9], c[8], batchText(c[11], c[14])], ct: c[3], h: [c[6]] });
export const polishFind = (j: PolishJob, at?: { machine: string | null; run: string | null }): Findable => ({ texts: [j.job_no, j.batch_no, batchText(at?.machine, at?.run), ...(j.names ?? []).map((n) => batchText(n.machine, n.run)), ...j.pieces.flatMap((p) => [p.no, p.code])],
  pcs: j.pieces.length, ct: j.status === 'issued' ? j.weight_in : j.weight_out, h: [meanOf(j.pieces.map((p) => p.after ?? p.before))] });
export const batchFind = (b: Batch, on?: string | null): Findable => ({ texts: [b.batch_no, batchText(b.ident_machine, b.ident_run), batchText(on, b.ident_run)], pcs: (b.cells ?? []).length,
  ct: Number(b.weight_now) || Number(b.total_weight) || null, h: [meanOf((b.cells ?? []).map((c) => b.now_heights?.[String(c.cell_no)] ?? c.start_height))] });
