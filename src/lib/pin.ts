// Offline PIN check against the bcrypt hash cached from device_bootstrap. 5 wrong tries → 5-minute lockout (per phone).
import bcrypt from 'bcryptjs';
import { kvGet, kvSet } from './db';
import { supabase } from './supabase';

const MAX_TRIES = 5, LOCK_MS = 5 * 60_000;
type Tries = Record<string, { n: number; until?: number }>;

/** "1 try left", "3 tries left" */
export const triesText = (n: number | undefined) => `${n ?? 0} ${n === 1 ? 'try' : 'tries'} left`;
export async function checkPinOffline(personId: string, pin: string, hash: string | null, now = Date.now(), /** the server's lock, as last heard */ lockedUntil?: string | null):
  Promise<{ ok: true } | { ok: false; error: 'LOCKED' | 'WRONG_PIN' | 'NO_PIN'; triesLeft?: number; until?: number }> {
  const server = lockedUntil ? Date.parse(lockedUntil) : 0;
  if (server > now) return { ok: false, error: 'LOCKED', until: server };
  if (!hash) return { ok: false, error: 'NO_PIN' };
  const tries = (await kvGet<Tries>('pin_tries')) ?? {};
  const t = tries[personId] ?? { n: 0 };
  if (t.until && t.until > now) return { ok: false, error: 'LOCKED', until: t.until };
  // bcryptjs understands Postgres pgcrypto $2a$ hashes.
  const ok = await bcrypt.compare(pin, hash);
  if (ok) { delete tries[personId]; await kvSet('pin_tries', tries); return { ok: true }; }
  const n = (t.until && t.until <= now ? 0 : t.n) + 1;
  tries[personId] = n >= MAX_TRIES ? { n, until: now + LOCK_MS } : { n };
  await kvSet('pin_tries', tries);
  return n >= MAX_TRIES ? { ok: false, error: 'LOCKED', until: now + LOCK_MS } : { ok: false, error: 'WRONG_PIN', triesLeft: MAX_TRIES - n };
}

/** For a sign-off where the phone holds no hash (an Admin on a shared device, 0210): the server checks the PIN and counts the tries. */
export async function checkPinOnServer(personId: string, pin: string):
  Promise<{ ok: true } | { ok: false; error: 'LOCKED' | 'WRONG_PIN' | 'NO_PIN' | 'OFFLINE'; triesLeft?: number }> {
  const { data, error } = await supabase().rpc('verify_person_pin', { p_person_id: personId, p_pin: pin });
  if (error) return { ok: false, error: 'OFFLINE' };
  const r = data as { ok: boolean; error?: 'LOCKED' | 'WRONG_PIN' | 'NO_PIN'; tries_left?: number };
  return r.ok ? { ok: true } : { ok: false, error: r.error ?? 'WRONG_PIN', triesLeft: r.tries_left };
}
