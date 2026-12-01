// Local offline store (IndexedDB via Dexie): bootstrap cache, master cache, and the mutation outbox.
import Dexie, { type Table } from 'dexie';

export interface OutboxItem {
  client_id: string;            // UUID made on the phone; the server upserts by it (idempotent)
  kind: string;                 // e.g. 'person_session.open_offline'
  payload: unknown;
  device_time: string;          // ISO, when it really happened
  person_session_id: string | null;
  status: 'pending' | 'sent' | 'conflict';
  error?: string | null;
  attempts: number;
  created_at: number;
}
export interface KV { key: string; value: unknown }

class PearlDB extends Dexie {
  outbox!: Table<OutboxItem, string>;
  kv!: Table<KV, string>;
  constructor(name = 'pearl-cvd') {
    super(name);
    this.version(1).stores({ outbox: 'client_id, status, created_at', kv: 'key' });
  }
}
let _db: PearlDB | null = null;
export const db = () => (_db ??= new PearlDB());
export const _setDbForTests = (d: PearlDB) => { _db = d; };
export { PearlDB };

export async function kvGet<T>(key: string): Promise<T | undefined> { return (await db().kv.get(key))?.value as T | undefined; }
export async function kvSet(key: string, value: unknown) { await db().kv.put({ key, value }); }
