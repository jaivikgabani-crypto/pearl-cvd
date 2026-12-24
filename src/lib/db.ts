// Local offline store (IndexedDB via Dexie): bootstrap cache, master cache, and the mutation outbox.
import Dexie, { type Table } from 'dexie';

export interface OutboxItem {
  client_id: string;            // UUID made on the phone; the server upserts by it (idempotent)
  kind: string;                 // e.g. 'person_session.open_offline'
  payload: unknown;
  device_time: string;          // ISO, when it really happened
  person_session_id: string | null;
  status: 'pending' | 'sent' | 'conflict' | 'dismissed';
  error?: string | null;
  attempts: number;
  created_at: number;
  sent_at?: number;             // when the server accepted it (device clock)
}
export interface KV { key: string; value: unknown }
export interface PhotoItem { id: string; blob: Blob; original?: Blob; path: string; status: 'pending' | 'uploaded'; created_at: number; taken_at: string }

class PearlDB extends Dexie {
  outbox!: Table<OutboxItem, string>;
  kv!: Table<KV, string>;
  photos!: Table<PhotoItem, string>;
  constructor(name = 'pearl-cvd') {
    super(name);
    this.version(1).stores({ outbox: 'client_id, status, created_at', kv: 'key' });
    this.version(2).stores({ outbox: 'client_id, status, created_at', kv: 'key', photos: 'id, status, created_at' });
  }
}
let _db: PearlDB | null = null;
export const db = () => (_db ??= new PearlDB());
export const _setDbForTests = (d: PearlDB) => { _db = d; };
export { PearlDB };

/** iOS cuts off the storage step in progress when the app goes to the background ("AbortError: Transaction aborted", Sentry PEARL-CVD-M):
 *  do it once more. Only for steps that are safe to repeat (reads, a put of the same value); a second failure still comes out. */
export async function onceMore<T>(step: () => PromiseLike<T>): Promise<T> {
  try { return await step(); } catch (e) { if ((e as Error)?.name !== 'AbortError') throw e; return await step(); }
}
export async function kvGet<T>(key: string): Promise<T | undefined> { return (await onceMore(() => db().kv.get(key)))?.value as T | undefined; }
export async function kvSet(key: string, value: unknown) { await onceMore(() => db().kv.put({ key, value })); }
/** Save copies for offline after the screen has drawn them (owner 22-12-2026: 1 MB of floor data was written before it was shown).
 *  All in one write, so a snapshot and the time it was asked for never part. */
export function kvSaveSoon(values: Record<string, unknown>) {
  setTimeout(() => { db().kv.bulkPut(Object.entries(values).map(([key, value]) => ({ key, value }))).catch((e: unknown) => console.warn('offline copy not saved', e)); }, 50);
}

// Last answers kept in memory (owner 22-12-2026: tabs open at once): a screen starts from here, then the phone storage, then the server.
const held = new Map<string, unknown>();
export const memGet = <T>(key: string) => held.get(key) as T | undefined;
export const memSet = (key: string, value: unknown) => { held.set(key, value); };
export const memDrop = (key: string) => { held.delete(key); };
/** the memory copy, else the saved copy (which then stays in memory; never over a newer one that arrived meanwhile) */
export async function memLoad<T>(key: string): Promise<T | undefined> {
  if (!held.has(key)) { const v = await kvGet<T>(key); if (v !== undefined && !held.has(key)) held.set(key, v); }
  return memGet<T>(key);
}
