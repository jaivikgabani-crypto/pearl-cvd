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
