'use client';
// Photos of pieces and batches (owner 16-12-2026, photo-first).
//  · useThumb: the cover photo of a list row / grid card (0155: plotting while growing, growth side once a cycle ended). Rows ask one at a time; the asks of one render are collected for 30 ms and
//    answered with one piece_thumbs() call (0128) + one photoLinks() signing call.
//  · useGallery: every photo of one item for a detail page's photo strip (photos table, index photos(entity_type, entity_id)).
//  · seed / block: its own photos
//  · chocolate: the photos of the cycle that made it (result), else of its batch
//  · batch: the batch photo (layout at Make a batch) and the photos of its cycles (plotting / result)
import { useEffect, useState } from 'react';
import { cropCycle, latestCrops } from './blockCrops';
import { photoLinks } from './photos';
import { supabase } from './supabase';

export type ThumbKind = 'seed' | 'block' | 'chocolate' | 'batch';
export interface PhotoRow { id: string; entity_type: string; entity_id: string; storage_path: string; kind: string; taken_at: string; cycle_no?: number | null }

const CHUNK = 100;
const chunks = <T,>(xs: T[]) => Array.from({ length: Math.ceil(xs.length / CHUNK) }, (_, i) => xs.slice(i * CHUNK, (i + 1) * CHUNK));
const newestFirst = (a: PhotoRow, b: PhotoRow) => String(b.taken_at).localeCompare(String(a.taken_at));

const rowsCache = new Map<string, PhotoRow[]>();          // `${kind}:${id}` → its photos, newest first
const urlCache = new Map<string, string | null>();        // `${kind}:${id}` → signed preview of the newest, or null (no photo)
const signedAt = new Map<string, number>(); const URL_MS = 50 * 60_000;   // signed links live an hour: a phone left open asks again
const coverCache = new Map<string, { path: string; kind: string; cycle_no: number | null }>();   // `batch:${id}` → what its cover shows
const revs = new Map<string, string>();                   // `batch:${id}` → the state (stage, cycles) its cover was asked for
const listeners = new Map<string, Set<() => void>>();
let queue = new Set<string>(); let timer: ReturnType<typeof setTimeout> | null = null;

/** the photos of many items at once (pure: queries only what is not known yet) */
export async function resolvePhotos(items: { kind: ThumbKind; id: string }[], fresh = false): Promise<Map<string, PhotoRow[]>> {
  const sb = supabase(); const out = new Map<string, PhotoRow[]>();
  const need = items.filter((x) => x.id && (fresh || !rowsCache.has(`${x.kind}:${x.id}`)));
  if (need.length) {
    // chocolates → the cycle that made them and their batch
    const chocIds = [...new Set(need.filter((x) => x.kind === 'chocolate').map((x) => x.id))];
    const choc = new Map<string, { batch_id: string | null; origin_cycle_id: string | null }>();
    for (const ids of chunks(chocIds)) {
      const { data } = await sb.from('chocolates').select('id, batch_id, origin_cycle_id').in('id', ids);
      for (const r of (data ?? []) as { id: string; batch_id: string | null; origin_cycle_id: string | null }[]) choc.set(r.id, r);
    }
    // batches → their cycles
    const batchIds = [...new Set([...need.filter((x) => x.kind === 'batch').map((x) => x.id), ...[...choc.values()].map((c) => c.batch_id).filter((x): x is string => !!x)])];
    const cyclesOf = new Map<string, string[]>(); const cycleNo = new Map<string, number>();
    for (const ids of chunks(batchIds)) {
      const { data } = await sb.from('cycles').select('id, batch_id, cycle_no').in('batch_id', ids).is('deleted_at', null);
      for (const r of (data ?? []) as { id: string; batch_id: string; cycle_no: number }[]) { cyclesOf.set(r.batch_id, [...(cyclesOf.get(r.batch_id) ?? []), r.id]); cycleNo.set(r.id, r.cycle_no); }
    }
    // every entity whose photos count
    const ents = new Set<string>();
    for (const x of need) {
      ents.add(x.id);
      if (x.kind === 'batch') for (const c of cyclesOf.get(x.id) ?? []) ents.add(c);
      if (x.kind === 'chocolate') { const c = choc.get(x.id); if (c?.origin_cycle_id) ents.add(c.origin_cycle_id); if (c?.batch_id) { ents.add(c.batch_id); for (const y of cyclesOf.get(c.batch_id) ?? []) ents.add(y); } }
    }
    const byEnt = new Map<string, PhotoRow[]>();
    for (const ids of chunks([...ents])) {
      const { data, error } = await sb.from('photos').select('id, entity_type, entity_id, storage_path, kind, taken_at')
        .in('entity_type', ['seed', 'block', 'batch', 'cycle']).in('entity_id', ids).is('deleted_at', null);
      if (error) throw error;
      for (const r of (data ?? []) as PhotoRow[]) byEnt.set(r.entity_id, [...(byEnt.get(r.entity_id) ?? []), { ...r, cycle_no: cycleNo.get(r.entity_id) ?? null }]);
    }
    const of = (...ids: (string | null | undefined)[]) => {   // one list, a layout copied into cycle 1 shown once
      const seen = new Set<string>(); const rows: PhotoRow[] = [];
      for (const r of ids.flatMap((i) => (i ? byEnt.get(i) ?? [] : [])).sort(newestFirst)) if (!seen.has(r.storage_path)) { seen.add(r.storage_path); rows.push(r); }
      return rows;
    };
    for (const x of need) {
      let rows: PhotoRow[];
      if (x.kind === 'batch') rows = of(x.id, ...(cyclesOf.get(x.id) ?? []));
      else if (x.kind === 'chocolate') {
        const c = choc.get(x.id);
        rows = of(c?.origin_cycle_id);
        if (!rows.length && c?.batch_id) rows = of(c.batch_id, ...(cyclesOf.get(c.batch_id) ?? []));
      } else rows = latestCrops(of(x.id));   // block crops: the newest of each cycle (24-12-2026)
      rowsCache.set(`${x.kind}:${x.id}`, rows);
    }
  }
  for (const x of items) out.set(`${x.kind}:${x.id}`, rowsCache.get(`${x.kind}:${x.id}`) ?? []);
  return out;
}

// list rows / photo grid: one piece_thumbs call (0128: at most one path per id) + one signing call for all asks of a render
async function flush() {
  const keys = [...queue]; queue = new Set(); timer = null;
  const ids = (k: ThumbKind) => keys.filter((x) => x.startsWith(`${k}:`)).map((x) => x.slice(k.length + 1));
  try {
    const { data, error } = await supabase().rpc('piece_thumbs', { p_seeds: ids('seed'), p_blocks: ids('block'), p_chocolates: ids('chocolate'), p_batches: ids('batch') });
    if (error) throw error;
    const { _covers, ...path } = (data ?? {}) as Record<string, string> & { _covers?: Record<string, { kind: string; cycle_no: number | null }> };
    for (const [id, c] of Object.entries(_covers ?? {})) if (path[id]) coverCache.set(`batch:${id}`, { ...c, path: path[id] });
    const first = new Map(keys.map((k) => [k, path[k.slice(k.indexOf(':') + 1)] ?? null]));
    const signed = await photoLinks([...new Set([...first.values()].filter((p): p is string => !!p))]);
    for (const k of keys) { const p = first.get(k); urlCache.set(k, p ? signed[p] ?? null : null); signedAt.set(k, Date.now()); }
  } catch {
    for (const k of keys) urlCache.set(k, null);   // a failed lookup shows no photo; asked again after a minute
    setTimeout(() => { for (const k of keys) urlCache.delete(k); }, 60_000);
  }
  for (const k of keys) listeners.get(k)?.forEach((f) => f());
}

/** what the cover of a batch shows: the words under it (Plotting, Growth C2) and its store path, known once its useThumb has answered */
export function coverOf(id: string): { words: string; path: string | null } {
  const c = coverCache.get(`batch:${id}`); if (!c) return { words: 'Photo', path: null };
  const k = c.kind === 'result_growth' ? 'Growth' : c.kind === 'plotting' ? 'Plotting' : photoCaption({ kind: c.kind });
  return { words: isResult(c.kind) && c.cycle_no ? `${k} C${c.cycle_no}` : k, path: c.path };
}

export function forgetThumbs(items: { kind: ThumbKind; id: string }[]) {   // new photos saved on them (24-12-2026): asked again where shown
  for (const x of items) { const key = `${x.kind}:${x.id}`; rowsCache.delete(key); urlCache.delete(key); galleries.delete(key); if (listeners.get(key)?.size) queue.add(key); }
  if (queue.size) timer ??= setTimeout(() => void flush(), 30);
}
/** the signed preview of an item's cover photo: undefined while asking, null when it has none (or offline).
 *  rev: the state of the batch; when it changes (a cycle started or ended) the cover is asked again */
export function useThumb(kind: ThumbKind, id: string | null | undefined, rev?: string): string | null | undefined {
  const key = id ? `${kind}:${id}` : '';
  const [, bump] = useState(0);
  useEffect(() => {
    if (!key) return;
    const f = () => bump((n) => n + 1);
    if (!listeners.has(key)) listeners.set(key, new Set());
    listeners.get(key)!.add(f);
    if (rev !== undefined && navigator.onLine) { if (revs.has(key) && revs.get(key) !== rev) urlCache.delete(key); revs.set(key, rev); }
    const stale = urlCache.has(key) && Date.now() - (signedAt.get(key) ?? Date.now()) > URL_MS;
    if ((stale || !urlCache.has(key)) && navigator.onLine) { queue.add(key); timer ??= setTimeout(() => void flush(), 30); }
    return () => { listeners.get(key)?.delete(f); };
  }, [key, rev]);
  if (!key) return null;
  if (urlCache.has(key)) return urlCache.get(key);
  return typeof navigator !== 'undefined' && !navigator.onLine ? null : undefined;
}

export interface Gallery { src: string; full: string | null; alt: string; caption: string; kind: string; taken_at: string; path?: string }
/** the short caption under a photo in a strip (owner 16-12-2026): Plotting · Layout, Result · Cycle 1, Laser, Polish, Purchase */
export function photoCaption(p: { kind: string; entity_type?: string | null; cycle_no?: number | null }): string {
  if (p.entity_type === 'batch' || (p.kind === 'plotting' && p.cycle_no == null)) return 'Plotting · Layout';
  const k = ({ plotting: 'Plotting', result: 'Result', result_growth: 'Growth side', result_seed: 'Seed side', result_sheet: 'Sheet', laser: 'Laser', polish: 'Polish', purchase: 'Purchase', piece: 'Piece', shutdown: 'Shut down', defect: 'Defect', condition: 'Condition check' } as Record<string, string>)[p.kind]
    ?? p.kind.charAt(0).toUpperCase() + p.kind.slice(1).replace(/_/g, ' ');
  return p.cycle_no == null ? k : p.cycle_no < 0 ? `${k} · failed start` : `${k} · Cycle ${p.cycle_no}`;
}
/** result photos of a cycle: growth side, seed side, sheet (owner 23-12-2026); kind 'result' = saved before the slots */
export const isResult = (kind: string) => kind === 'result' || kind.startsWith('result_');
const SLOT = ['result_growth', 'result', 'result_seed', 'result_sheet'];
/** one cycle's result photos: growth side, (older) result, seed side, sheet; in the order taken inside a slot */
export const resultOrder = <T extends { kind: string; taken_at: string }>(ps: T[]) => ps.filter((p) => isResult(p.kind))
  .sort((a, b) => SLOT.indexOf(a.kind) - SLOT.indexOf(b.kind) || String(a.taken_at).localeCompare(String(b.taken_at)));
/** a newest-first strip in which the labelled result photos of a cycle stand growth side → seed side → sheet (the sheet is saved last, so it came first) */
export function stripOrder<T extends { kind: string; taken_at: string; cycle_no?: number | null }>(ps: T[]): T[] {
  const newest = [...ps].sort((a, b) => String(b.taken_at).localeCompare(String(a.taken_at))); const slot = (p: T) => p.kind.startsWith('result_');
  const left = new Map<number | null, T[]>();
  for (const p of newest) if (slot(p)) { const c = p.cycle_no ?? null; if (!left.has(c)) left.set(c, resultOrder(newest.filter((x) => slot(x) && (x.cycle_no ?? null) === c))); }
  return newest.map((p) => (slot(p) ? left.get(p.cycle_no ?? null)!.shift()! : p));
}
const galleries = new Map<string, { at: number; g: Gallery[] }>();   // the last strip of an item, drawn at once when it is opened (owner 23-12-2026)
export const galleryNow = (key: string) => { const c = galleries.get(key); return c && Date.now() - c.at < 50 * 60_000 ? c.g : undefined; };   // signed links live an hour
const toGallery = (rows: PhotoRow[], small: Record<string, string>, big: Record<string, string>): Gallery[] => stripOrder(rows).filter((r) => small[r.storage_path]).map((r) => { const caption = photoCaption({ ...r, cycle_no: r.cycle_no ?? cropCycle(r.storage_path) });
  return { src: small[r.storage_path], full: big[r.storage_path] ?? null, alt: `${caption} photo`, caption, kind: r.kind, taken_at: r.taken_at, path: r.storage_path }; });
/** the strips of many items before they are opened: one read of the photos, one signing call, then the newest picture of each, two at a time
 *  (pictures false: a long list, only the links) */
export async function warmGalleries(kind: ThumbKind, ids: string[], pictures = true): Promise<void> {
  const want = [...new Set(ids)].filter((id) => !galleryNow(`${kind}:${id}`)); if (!want.length || !navigator.onLine) return;
  const rows = await resolvePhotos(want.map((id) => ({ kind, id })), true);
  const small = await photoLinks([...new Set([...rows.values()].flat().map((r) => r.storage_path))]);
  for (const [key, r] of rows) galleries.set(key, { at: Date.now(), g: toGallery(r, small, {}) });
  if (!pictures || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData || typeof Image === 'undefined') return;
  const srcs = want.map((id) => galleryNow(`${kind}:${id}`)?.[0]?.src).filter((x): x is string => !!x);
  const one = async () => { for (let u = srcs.shift(); u && !document.hidden; u = srcs.shift()) { const url = u; await new Promise<void>((ok) => { const i = new Image(); i.onload = i.onerror = () => ok(); i.src = url; }); } };
  await Promise.all([one(), one()]);
}
export function useGallery(kind: ThumbKind, id: string | null | undefined): Gallery[] | undefined {
  const key = id ? `${kind}:${id}` : '';
  const [st, setSt] = useState<{ key: string; g: Gallery[] } | null>(null);
  useEffect(() => {
    if (!key || !navigator.onLine) return;
    let stop = false;
    const show = (g: Gallery[]) => { galleries.set(key, { at: Date.now(), g }); if (!stop) setSt({ key, g }); };
    void (async () => {
      try {
        const rows = (await resolvePhotos([{ kind, id: id! }], true)).get(key) ?? [];   // asked again: a photo may have been added since
        const paths = rows.map((r) => r.storage_path); if (!paths.length) { show([]); return; }
        // the previews do not wait for the links of the originals
        const small = await photoLinks(paths); show(toGallery(rows, small, {}));
        show(toGallery(rows, small, await photoLinks(paths, 'original')));
      } catch { if (!stop) setSt((s) => (s?.key === key ? s : { key, g: galleryNow(key) ?? [] })); /* no photos shown: the type badge */ }
    })();
    return () => { stop = true; };
  }, [key]);   // eslint-disable-line react-hooks/exhaustive-deps -- key holds kind and id
  if (!key || (typeof navigator !== 'undefined' && !navigator.onLine)) return [];
  return st?.key === key ? st.g : galleryNow(key);
}

/** tests only */
export function _resetThumbsForTests() { rowsCache.clear(); urlCache.clear(); signedAt.clear(); coverCache.clear(); revs.clear(); listeners.clear(); galleries.clear(); queue = new Set(); timer = null; }
