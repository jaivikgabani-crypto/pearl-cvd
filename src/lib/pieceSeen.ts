// The piece page from memory (owner 23-12-2026, screen recording: "Looking up …" for a second on a piece the list had just shown):
//  · what the tapped list row already said (type, number, status, size), drawn at once, and its id, so the photo is asked for straight away
//  · the last answers per person and piece, drawn at once when it is opened again, then refreshed
export interface SeenRow { type: 'seed' | 'block' | 'chocolate'; id: string; no: string; code: string | null; status: string; barcode?: string | null; machine?: string | null; run?: string | null;
  weight?: number | null; length?: number | null; width?: number | null; height?: number | null; color?: string | null }
const rows = new Map<string, SeenRow>(); const pages = new Map<string, unknown>();
const put = <V>(m: Map<string, V>, k: string, v: V) => { m.delete(k); m.set(k, v); if (m.size > 60) m.delete(m.keys().next().value as string); };
export const sawRow = (r: SeenRow) => put(rows, r.no, r);
export const seenRow = (q: string) => rows.get(q) ?? [...rows.values()].find((r) => r.barcode === q);
export const keepPage = (person: string, q: string, v: unknown) => put(pages, `${person}|${q}`, v);
export const keptPage = <T>(person: string, q: string) => pages.get(`${person}|${q}`) as T | undefined;
