// Offline mutation queue. Every entry is written locally first, then pushed in order.
// The server (sync_push) is idempotent, so re-sending after a dropped connection is safe.
// Nothing is ever silently dropped: rejected items stay as 'conflict' and show in the badge.
import { db, onceMore, type OutboxItem } from './db';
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

/** numbers the server gave out with a save: seeds that became blocks, slices that became seeds, a renamed batch */
export function resultNumbers(result: unknown) {
  const r = (result ?? {}) as { new_blocks?: { cell_no: number; block_no: string }[]; new_seeds?: string[]; new_batch_no?: string; old_batch_no?: string };
  return { made: Array.isArray(r.new_blocks) ? r.new_blocks : [], seeds: Array.isArray(r.new_seeds) ? r.new_seeds : [],
    renamed: r.new_batch_no ? [{ old: r.old_batch_no ?? '', now: r.new_batch_no }] : [] };
}
export function announceNumbers(made: { cell_no: number; block_no: string }[], seedsMade: string[], renamed: { old: string; now: string }[], sentTo?: string) {
  if (made.length) announce({ level: 'big', title: `${sentTo ? `Sent to ${sentTo} · ` : ''}${made.length} new block number${made.length === 1 ? '' : 's'}`,
    sub: [...made].sort((a, b) => a.cell_no - b.cell_no).map((x) => `${x.cell_no} → ${x.block_no}`).join(' · ') });
  if (seedsMade.length) announce({ level: 'big', title: `${seedsMade.length} new seed number${seedsMade.length === 1 ? '' : 's'}`, sub: `${seedsMade.join(' · ')} · sliced at the laser, ready for a layout` });
  if (renamed.length) announce({ level: 'big', title: `New batch number ${renamed.map((x) => x.now).join(', ')}`,
    sub: `${renamed.map((x) => `${x.old} → ${x.now}`).join(' · ')} · the pieces changed, earlier cycles stay with it` });
}
export interface FlushResult { sent: number; conflicts: number; failed: boolean; waiting?: number }

/** Saves a screen is waiting on (act): their result is shown on that screen, so flush does not toast them as well. */
export const watched = new Set<string>();

/** What an entry is about: entries that share one of these keep their order (owner 16-12-2026: one stuck photo must not hold up
 *  unrelated saves; a later entry of the same batch / machine / job / piece still waits for it). */
const ID_KEYS = ['batch_id', 'machine_id', 'job_id', 'cycle_id', 'box_id', 'run_id', 'chocolate_id', 'issue_id', 'transfer_id', 'maintenance_id', 'repair_id', 'input_id'];
export function entityKeys(payload: unknown): string[] {
  const p = (payload ?? {}) as Record<string, unknown>; const out: string[] = [];
  for (const k of ID_KEYS) if (typeof p[k] === 'string' && p[k]) out.push(`${k}:${p[k]}`);
  for (const k of ['cells', 'pieces', 'add', 'rows']) if (Array.isArray(p[k])) for (const x of p[k] as Record<string, unknown>[]) if (x && typeof x.piece_id === 'string') out.push(`piece:${x.piece_id}`);
  for (const k of ['block_ids', 'chocolate_ids']) if (Array.isArray(p[k])) for (const x of p[k] as unknown[]) if (typeof x === 'string') out.push(`piece:${x}`);
  return out;
}

/** Push pending items in creation order, in batches. Safe to call often; only one flush runs at a time. */
export function flush(push: PushFn, batchSize = 50, ready: (item: OutboxItem) => boolean | Promise<boolean> = () => true): Promise<FlushResult> {
  if (flushing) return flushing;
  flushing = (async () => {
    let sent = 0, conflicts = 0, waitingNow = 0;
    try {
      for (;;) {
        const all = await db().outbox.where('status').equals('pending').sortBy('created_at');
        // an entry not ready yet (its photo has not uploaded) waits, and so does every later entry about the same batch / machine /
        // job / piece; unrelated entries go on (owner 16-12-2026: no head-of-line blocking)
        const batch: OutboxItem[] = []; const held = new Set<string>(); let waiting = 0;
        for (const it of all) {
          if (batch.length >= batchSize) break;
          const keys = entityKeys(it.payload);
          if (keys.some((k) => held.has(k)) || !(await ready(it))) { waiting++; keys.forEach((k) => held.add(k)); continue; }
          batch.push(it);
        }
        waitingNow = waiting;
        if (!batch.length) break;
        let res;
        try {
          res = await push(batch.map(({ client_id, kind, payload, device_time, person_session_id }) => ({ client_id, kind, payload, device_time, person_session_id })));
        } catch {
          await db().outbox.bulkPut(batch.map((b) => ({ ...b, attempts: b.attempts + 1 })));
          return { sent, conflicts, failed: true };
        }
        const byId = new Map(res.map((r) => [r.client_id, r]));
        const made: { cell_no: number; block_no: string }[] = []; const renamed: { old: string; now: string }[] = []; const seedsMade: string[] = []; const refused: string[] = [];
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
            else { await db().outbox.put({ ...b, status: 'conflict', error: r.error ?? r.status }); conflicts++; if (!watched.has(b.client_id)) refused.push(r.error ?? r.status); }
          }
        });
        announceNumbers(made, seedsMade, renamed);
        // never silent (owner 16-12-2026): a save refused in the background shows a red toast that opens /sync
        if (refused.length) announce({ level: 'fail', title: 'Save failed · tap to review', sub: refused[0].replace(/_/g, ' '), href: '/sync' });
        if (res.length < batch.length) return { sent, conflicts, failed: true };
      }
      if (sent) await setLastSync(new Date());
      return { sent, conflicts, failed: false, ...(waitingNow ? { waiting: waitingNow } : {}) };
    } finally { flushing = null; notify(); }
  })();
  return flushing;
}

export async function pendingItems() { return db().outbox.where('status').equals('pending').sortBy('created_at'); }
/** Pending entries + entries sent after `since` (a snapshot fetched before they reached the server does not contain them yet). */
export async function itemsSince(since: number) {
  const [pend, sent] = await onceMore(async () => Promise.all([pendingItems(), db().outbox.where('status').equals('sent').filter((i) => (i.sent_at ?? 0) > since).toArray()]));
  return [...sent, ...pend].sort((a, b) => a.created_at - b.created_at);
}
export async function conflictItems() { return db().outbox.where('status').equals('conflict').reverse().sortBy('created_at'); }
/** Dismissed (owner 16-12-2026): its own status, so it is never replayed into the screens as if it had been saved. */
export async function dismissConflict(id: string) { const it = await db().outbox.get(id); if (it) { await db().outbox.put({ ...it, status: 'dismissed', error: `dismissed: ${it.error}` }); notify(); } }
/** Send a refused entry again as it was (e.g. after a server fix), without typing it again. */
export async function retryConflict(id: string) { const it = await db().outbox.get(id); if (it && it.status === 'conflict') { await db().outbox.put({ ...it, status: 'pending', attempts: 0, error: null }); notify(); } }
/** Wait until an entry is sent or refused; null after `ms` (still waiting: offline or slow). */
export function settled(id: string, ms: number): Promise<OutboxItem | null> {
  return new Promise((resolve) => {
    let done = false;
    const check = async () => { const it = await db().outbox.get(id); if (!done && it && it.status !== 'pending') { done = true; stop(); clearTimeout(t); resolve(it); } };
    const stop = subscribe(() => { void check(); });
    const t = setTimeout(() => { if (!done) { done = true; stop(); resolve(null); } }, ms);
    void check();
  });
}

export async function counts() {
  const [pending, conflict] = await onceMore(async () => Promise.all([
    db().outbox.where('status').equals('pending').count(),
    db().outbox.where('status').equals('conflict').count(),
  ]));
  const last = (await onceMore(() => db().kv.get('last_sync')))?.value as string | undefined;
  return { pending, conflict, lastSync: last ? new Date(last) : null };
}
async function setLastSync(d: Date) { await db().kv.put({ key: 'last_sync', value: d.toISOString() }); }

const listeners = new Set<() => void>();
export const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
function notify() { listeners.forEach((f) => f()); }
