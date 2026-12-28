// A label scanned or pasted on the Vault Boxes screens (28-12-2026): the clean code a search box filters by. Every label form is read by the one
// parser (scanResolve / shortcode); what a person types by hand is left as typed. Pure rules, drawn by components/boxes/ScanInput.
import { readScan } from './scanResolve';
import { fromShortCode, normalizeScan, splitLabel } from './shortcode';

/** an app link or route: https://app.pearllgd.com/scan?c=CH_1113, /packet?id=…, /boxes?no=BOX-3 */
const LINK = /^(?:https?:\/\/[^/\s]+)?\/(?:scan|boxes|packet|piece|machine|batch)\/?\?(\S+)$/i;
/** a payload only a label or a link has, safe to clean while a scanner is still "typing" (it has stopped for a moment) */
export const isLabelPayload = (raw: string) => /^(https?:\/\/|\/[a-z]+\/?\?|PEARL[^A-Za-z0-9])/i.test(raw.trim());

/** the code a payload names; `byId` turns a box or packet id into its number. A plain typed text comes back unchanged */
export function searchCode(raw: string, byId: (id: string) => string | null | undefined = () => null): string {
  const t = raw.trim(); if (!t) return raw;
  const link = t.match(LINK);
  if (link) {
    const q = new URLSearchParams(link[1]); const id = q.get('id') ?? q.get('box');
    if (id) return byId(id.toLowerCase()) ?? raw;
    const v = q.get('c') ?? q.get('no') ?? q.get('q') ?? q.get('code'); return v ? searchCode(v, byId) : raw;
  }
  const scan = readScan(t);
  if (scan.box) return scan.box.no || (scan.box.id && byId(scan.box.id)) || raw;
  if (scan.job) return raw;
  const slip = splitLabel(t); if (slip.no) return slip.no;   // a slip of today: its own number decides
  if (/^PEARL[^A-Za-z0-9]/i.test(t)) return normalizeScan(t);
  return t;
}
/** what the list is filtered by: the short codes of a chocolate (C1004, CH-1004) and the long barcodes are the lot's own number */
export function filterText(q: string): string {
  const t = q.trim(); const c = t.match(/^(?:C|CH[-\s]?)(\d{3,6})$/i); if (c) return fromShortCode(`C${c[1]}`);
  const bar = t.match(/^([13])0*(\d+)$/); return bar && t.length === 10 ? `${bar[1] === '1' ? 'S' : 'B'}${bar[2]}` : q;
}
