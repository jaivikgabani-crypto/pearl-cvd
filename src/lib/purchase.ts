// Purchase save payload (live bug 20-12-2026: "invalid input syntax for type uuid: """ after Excel upload + Bulk Import Images).
// Postgres casts several ids straight to uuid (create_purchase: site_id, seeds' size_band_id), so no id may be sent as "".
import type { PhotoRef } from './photos';

export interface PurchaseRow { size_band_id: string; color_id: string; stress_id: string; weight: string; length: string; width: string; height: string; lot_no: string; photos?: PhotoRef[]; imp?: boolean; edit?: boolean }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** a photo the server can store: real id and path */
export const goodPhoto = (p: Partial<PhotoRef> | null | undefined): p is PhotoRef => !!p && UUID.test(p.id ?? '') && !!p.path;

/** Every key ending in id ("site_id", "id", …) that is "" or blank becomes null; photo lists keep only real photos. Deep. */
export function cleanIds<T>(v: T): T {
  if (Array.isArray(v)) return v.map(cleanIds) as T;
  if (!v || typeof v !== 'object') return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (/(^|_)id$/i.test(k) && typeof x === 'string' && !x.trim()) out[k] = null;
    else if (k === 'photos' && Array.isArray(x)) out[k] = x.filter(goodPhoto);
    else out[k] = cleanIds(x);
  }
  return out as T;
}

const num = (s: string) => (s && Number.isFinite(Number(s)) ? Number(s) : null);

/** Rows with a weight → the seeds / blocks list create_purchase expects (numbers as numbers, blanks as null). */
export function purchaseRows(rows: PurchaseRow[], bandFor: (h: string) => string): Record<string, unknown>[] {
  // imp / edit are screen-only flags of the purchase form (owner 20-12-2026), never sent
  return rows.filter((r) => r.weight).map((row) => { const r = { ...row }; delete r.imp; delete r.edit; return cleanIds({
    ...r, size_band_id: r.size_band_id || bandFor(r.height), weight: Number(r.weight),
    length: num(r.length), width: num(r.width), height: num(r.height), lot_no: r.lot_no?.trim() || null, photos: r.photos ?? [],
  }); });
}
