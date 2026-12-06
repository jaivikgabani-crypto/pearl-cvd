// Offline mutation queue. Every entry is written locally first, then pushed in order.
// The server (sync_push) is idempotent, so re-sending after a dropped connection is safe.
// Nothing is ever silently dropped: rejected items stay as 'conflict' and show in the badge.
import { db, type OutboxItem } from './db';
import { announce } from './saved';

export function uuid(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); });
}

// strictly increasing, so entries made in the same millisecond are still sent in the order they were made
let lastStamp = 0;
const nextStamp = () => (lastStamp = Math.max(Date.now(), lastStamp + 0.001));

export async function enqueue(kind: string, payload: unknown, personSessionId: string | null, at = new Date()): Promise<string> {
  const item: OutboxItem = { client_id: uuid(), kind, payload, device_time: at.toISOString(), person_session_id: personSessionId,
                             status: 'pending', attempts: 0, created_at: nextStamp() };
  await db().outbox.add(item);
  notify();
  return item.client_id;
}

export type PushFn = (items: Pick<OutboxItem, 'client_id' | 'kind' | 'payload' | 'device_time' | 'person_session_id'>[]) =>
  Promise<{ client_id: string; status: string; error?: string | null; result?: unknown }[]>;

let flushing: Promise<FlushResult> | null = null;
export interface FlushResult { sent: number; conflicts: number; failed: boolean; waiting?: number }

/** Push pending items in creation order, in batches. Safe to call often; only one flush runs at a time. */
export function flush(push: PushFn, batchSize = 50, ready: (item: OutboxItem) => boolean | Promise<boolean> = () => true): Promise<FlushResult> {
  if (flushing) return flushing;
  flushing = (async () => {
    let sent = 0, conflicts = 0;
    try {
      for (;;) {
        const all = await db().outbox.where('status').equals('pending').sortBy('created_at').then((a) => a.slice(0, batchSize));
        // keep order: stop at the first item that is not ready yet (e.g. its photo has not uploaded)
        const batch: OutboxItem[] = [];
        for (const it of all) { if (!(await ready(it))) break; batch.push(it); }
        if (!batch.length) break;
        let res;
        try {
          res = await push(batch.map(({ client_id, kind, payload, device_time, person_session_id }) => ({ client_id, kind, payload, device_time, person_session_id })));
        } catch {
          await db().outbox.bulkPut(batch.map((b) => ({ ...b, attempts: b.attempts + 1 })));
          return { sent, conflicts, failed: true };
        }
        const byId = new Map(res.map((r) => [r.client_id, r]));
        const made: { cell_no: number; block_no: string }[] = []; const renamed: { old: string; now: string }[] = []; const seedsMade: string[] = [];
        await db().transaction('rw', db().outbox, async () => {
          for (const b of batch) {
            const r = byId.get(b.client_id);
            if (!r) { await db().outbox.put({ ...b, attempts: b.attempts + 1 }); continue; }
            if (r.status === 'applied') {
              await db().outbox.put({ ...b, status: 'sent', error: null, sent_at: Date.now() }); sent++;
              const nb = (r.result as { new_blocks?: { cell_no: number; block_no: string }[] } | null)?.new_blocks;   // seeds that became blocks (owner 05-12-2026)
              if (Array.isArray(nb)) made.push(...nb);
              const rn = r.result as { new_batch_no?: string; old_batch_no?: string } | null;   // pieces changed → new batch number (owner 06-12-2026)
              const ns = (r.result as { new_seeds?: string[] } | null)?.new_seeds;   // slices → new seeds (owner 06-12-2026)
              if (Array.isArray(ns)) seedsMade.push(...ns);
              if (rn?.new_batch_no) renamed.push({ old: rn.old_batch_no ?? '', now: rn.new_batch_no });
            }
            else { await db().outbox.put({ ...b, status: 'conflict', error: r.error ?? r.status }); conflicts++; }
          }
        });
        if (made.length) announce({ level: 'big', title: `${made.length} new block number${made.length === 1 ? '' : 's'}`,
          sub: made.sort((a, b) => a.cell_no - b.cell_no).map((x) => `${x.cell_no} → ${x.block_no}`).join(' · ') });
        if (seedsMade.length) announce({ level: 'big', title: `${seedsMade.length} new seed number${seedsMade.length === 1 ? '' : 's'}`, sub: `${seedsMade.join(' · ')} · sliced at the laser, ready for a layout` });
        if (renamed.length) announce({ level: 'big', title: `New batch number ${renamed.map((x) => x.now).join(', ')}`,
          sub: `${renamed.map((x) => `${x.old} → ${x.now}`).join(' · ')} · the pieces changed, earlier cycles stay with it` });
        if (res.length < batch.length) return { sent, conflicts, failed: true };
        if (batch.length < all.length) return { sent, conflicts, failed: false, waiting: all.length - batch.length };
      }
      if (sent) await setLastSync(new Date());
      return { sent, conflicts, failed: false };
    } finally { flushing = null; notify(); }
  })();
  return flushing;
}

export async function pendingItems() { return db().outbox.where('status').equals('pending').sortBy('created_at'); }
/** Pending entries + entries sent after `since` (a snapshot fetched before they reached the server does not contain them yet). */
export async function itemsSince(since: number) {
  const [pend, sent] = await Promise.all([pendingItems(), db().outbox.where('status').equals('sent').filter((i) => (i.sent_at ?? 0) > since).toArray()]);
  return [...sent, ...pend].sort((a, b) => a.created_at - b.created_at);
}
export async function conflictItems() { return db().outbox.where('status').equals('conflict').reverse().sortBy('created_at'); }
export async function dismissConflict(id: string) { const it = await db().outbox.get(id); if (it) { await db().outbox.put({ ...it, status: 'sent', error: `dismissed: ${it.error}` }); notify(); } }

export async function counts() {
  const [pending, conflict] = await Promise.all([
    db().outbox.where('status').equals('pending').count(),
    db().outbox.where('status').equals('conflict').count(),
  ]);
  const last = (await db().kv.get('last_sync'))?.value as string | undefined;
  return { pending, conflict, lastSync: last ? new Date(last) : null };
}
async function setLastSync(d: Date) { await db().kv.put({ key: 'last_sync', value: d.toISOString() }); }

const listeners = new Set<() => void>();
export const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
function notify() { listeners.forEach((f) => f()); }
