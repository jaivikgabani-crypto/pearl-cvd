// Same-batch continuation picker (owner 21-12-2026): search by machine (PE23), run (MAY02, MAY-02-26), batch no (P1084),
// chocolate (CH_1066) or packet code (PK PE23-MAY02 / CH · PE23-MAY02); newest-ended first; a link can pre-select a batch.
import { type Batch, batchMatches, batchTitle, formerList } from './floor';
import { packetQr } from './labels';
import { readPe, sameRun } from './scanResolve';
import { labelBatch, normalizeScan } from './shortcode';

const flat = (s: string | null | undefined) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** every text a batch can be found by, plain and with separators stripped */
export function contTexts(b: Batch): string[] {
  const mc = b.ident_machine ?? null; const run = b.ident_run ?? b.last_cycle?.run_no ?? null;
  const pk = packetQr(mc, run).replace(/^CH /, '');   // PE23-MAY02
  return [batchTitle(b, ''), b.batch_no, b.id, mc, run, b.last_cycle?.run_no, b.last_cycle?.chocolate?.chocolate_no, pk, `PK ${pk}`, `CH ${pk}`,
    ...formerList(b.former_nos).map((f) => f.no)].filter((x): x is string => !!x);
}

/** does a typed or scanned search find this batch? */
export function contMatches(b: Batch, raw: string): boolean {
  const q = normalizeScan(raw).trim(); if (!q) return true;
  const texts = contTexts(b);
  if (batchMatches(b, q, ...texts)) return true;
  // a new slip also has the year and the cycle: CH · PE23-MAY02-26 · C2 (owner 23-12-2026)
  const pe = readPe(q); if (pe && pe.cell == null && (pe.kind == null || pe.kind === 'CH' || pe.kind === 'PK')) return sameRun(pe, b.ident_machine ?? b.last_cycle?.machine, b.ident_run ?? b.last_cycle?.run_no, b.last_cycle?.machine);
  const fq = flat(q).replace(/^(PK|CH)(?=PE\d)/, '');   // "PK PE23-MAY02", "CH·PE23-MAY02" → PE23MAY02
  return fq.length >= 2 && texts.some((t) => flat(t).includes(fq));
}

/** new batches that wait for their first cycle on top (newest made first), then the newest-ended (audit 25-12-2026: a new batch stood last) */
export const contSort = (list: Batch[]) => { const no = (b: Batch) => Number(/\d+$/.exec(b.batch_no ?? '')?.[0] ?? Infinity), end = (b: Batch) => b.last_cycle?.end_at ?? null;
  return [...list].sort((a, b) => { const x = end(a), y = end(b); return x && y ? y.localeCompare(x) : !x && !y ? (no(a) === no(b) ? 0 : no(b) - no(a)) : x ? 1 : -1; }); };

/** a link's ?continue= / ?batch= value → the batch: id, batch no, else the only search match. A start label's whole link names its batch:
 *  that one or nothing, never "whatever else ran on that machine" */
export function contFind(list: Batch[], key: string | null | undefined): Batch | null {
  const named = labelBatch(key); if (named) return list.find((b) => b.id === named || flat(b.batch_no) === flat(named)) ?? null;
  const k = (key ?? '').trim(); if (!k) return null;
  const exact = list.find((b) => b.id === k || flat(b.batch_no) === flat(k));
  if (exact) return exact;
  const hits = list.filter((b) => contMatches(b, k));
  return hits.length === 1 ? hits[0] : null;
}

/** "3 h ago", "2 days ago" */
export const endedAgo = (iso: string | null | undefined, now = Date.now()) => {
  if (!iso) return ''; const h = (now - new Date(iso).getTime()) / 3_600_000;
  return h < 1 ? 'just now' : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`;
};
