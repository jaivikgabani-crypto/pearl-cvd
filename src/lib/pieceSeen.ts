// The piece page from memory (owner 23-12-2026, screen recording: "Looking up …" for a second on a piece the list had just shown):
//  · what the tapped list row already said (type, number, status, size), drawn at once, and its id, so the photo is asked for straight away
//  · the last answers per person and piece, drawn at once when it is opened again, then refreshed
import { floorNow, piecesNow } from './floor';
import { shortCode } from './shortcode';

export interface SeenRow { type: 'seed' | 'block' | 'chocolate'; id: string; no: string; code: string | null; status: string; barcode?: string | null; machine?: string | null; run?: string | null;
  weight?: number | null; length?: number | null; width?: number | null; height?: number | null; color?: string | null }
const rows = new Map<string, SeenRow>(); const pages = new Map<string, unknown>();
const put = <V>(m: Map<string, V>, k: string, v: V) => { m.delete(k); m.set(k, v); if (m.size > 60) m.delete(m.keys().next().value as string); };
export const sawRow = (r: SeenRow) => put(rows, r.no, r);
/** a scan or a link from any other list: the piece as the floor copy on this phone knows it (a batch's piece without its sizes: those are from before the cycle) */
function onFloor(q: string): SeenRow | undefined {
  const hit = (t: 'seed' | 'block', barcode: string | null | undefined, no: string) => no === q || (!!barcode && (barcode === q || shortCode(t, barcode, no) === q));
  const f = floorNow();
  for (const b of f?.batches ?? []) for (const c of b.cells ?? []) if (c.piece_id && hit(c.piece_type, c.barcode, c.piece_no))
    return { type: c.piece_type, id: c.piece_id, no: c.piece_no, code: shortCode(c.piece_type, c.barcode, c.piece_no), status: 'in_batch', barcode: c.barcode, machine: b.ident_machine, run: b.ident_run };
  const p = piecesNow();
  for (const [type, list] of [['seed', p?.seeds], ['block', p?.blocks]] as const) for (const [id, no, barcode, weight, length, width, height, , machine, run] of list ?? []) if (hit(type, barcode, no))
    return { type, id, no, code: shortCode(type, barcode, no), status: 'available', barcode, weight, length, width, height, machine, run };
  return undefined;
}
export const seenRow = (q: string) => rows.get(q) ?? [...rows.values()].find((r) => r.barcode === q) ?? onFloor(q);
export const keepPage = (person: string, q: string, v: unknown) => put(pages, `${person}|${q}`, v);
export const keptPage = <T>(person: string, q: string) => pages.get(`${person}|${q}`) as T | undefined;
