'use client';
// Owner recipe unlock (0193, owner 29-12-2026): an Owner sees recipe names and gas flows only for 6 hours after an Authenticator code.
// The server is the gate (owner_recipe_unlocked, telemetry_hidden). This keeps the phone's copy of the state, so every screen hides and
// shows at once and nothing already on the phone is shown after the time is up. Not known yet (offline, first load) = locked.
// No import of the session here: the session and the floor read this file.
import { useSyncExternalStore } from 'react';
import { kvSet, memDrop } from './db';
import { supabase } from './supabase';

export interface LockState { enrolled: boolean; /** this phone's clock; 0 = locked */ until: number }
export type CodeAnswer = { ok: boolean; error?: 'BAD_CODE' | 'LOCKED' | 'CODE_USED' | 'NOT_ENROLLED' | 'NO_SERVER'; attempts_left?: number; retry_seconds?: number };
export const VALID_MS = 6 * 3_600_000;

let owner: string | null = null;   // the person on the phone, when they are an Owner
const held = new Map<string, LockState>(); const timers = new Map<string, ReturnType<typeof setTimeout>>();
const unsent = new Set<string>();   // "Lock now" with no internet: told to the server as soon as it answers
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
const tell = () => listeners.forEach((f) => f());

export const isOpen = (pid: string | null | undefined, now = Date.now()) => !!pid && (held.get(pid)?.until ?? 0) > now;
/** true: an Owner who has not unlocked. Everyone else: false (what they see is decided as before). */
export const recipesHidden = () => !!owner && !isOpen(owner);
/** set by the session while it draws, so the first screen already knows */
export function setRecipeOwner(pid: string | null) { owner = pid; }
export const useRecipesHidden = () => useSyncExternalStore(subscribe, recipesHidden, () => false);
export const useLockState = (pid: string | null | undefined) => useSyncExternalStore(subscribe, () => (pid ? held.get(pid) ?? null : null), () => null);

/** the kept copy that holds the gases goes with the unlock */
const forget = (pid: string) => { const k = `telemetry_live:${pid}:open`; memDrop(k); void kvSet(k, []).catch(() => undefined); };
export function setLockState(pid: string, next: LockState) {
  const open = next.until > Date.now();
  held.set(pid, open ? next : { ...next, until: 0 }); clearTimeout(timers.get(pid));
  if (open) timers.set(pid, setTimeout(() => setLockState(pid, { ...next, until: 0 }), next.until - Date.now()));
  else forget(pid);
  tell();
}

let asked = 0;
export async function refreshLock(pid: string): Promise<void> {
  const n = ++asked;
  try {
    if (unsent.has(pid)) { const { error } = await supabase().rpc('owner_totp_lock'); if (error) return; unsent.delete(pid); }
    const { data, error } = await supabase().rpc('owner_totp_status');
    if (error || !data || n !== asked) return;
    const d = data as { enrolled: boolean; seconds_left: number };
    // seconds left, not the server's time of day: a phone's clock can be wrong
    setLockState(pid, { enrolled: d.enrolled, until: d.seconds_left > 0 ? Date.now() + d.seconds_left * 1000 : 0 });
  } catch { /* offline: stays as it is */ }
}

/** the session calls this while an Owner is signed in: now, on coming back to the app, and every few minutes */
export function watchLock(pid: string): () => void {
  const ask = () => { if (document.visibilityState === 'visible') { tell(); void refreshLock(pid); } };
  void refreshLock(pid);
  document.addEventListener('visibilitychange', ask); window.addEventListener('online', ask);
  const t = setInterval(ask, 5 * 60_000);
  return () => { document.removeEventListener('visibilitychange', ask); window.removeEventListener('online', ask); clearInterval(t); };
}

async function send(pid: string, fn: 'owner_totp_unlock' | 'owner_totp_confirm_setup', code: string): Promise<CodeAnswer> {
  const { data, error } = await supabase().rpc(fn, { p_code: code });
  if (error || !data) return { ok: false, error: 'NO_SERVER' };
  const a = data as CodeAnswer;
  if (a.ok) { asked++; unsent.delete(pid); setLockState(pid, { enrolled: true, until: Date.now() + VALID_MS }); void refreshLock(pid); }
  else if (a.error === 'NOT_ENROLLED') setLockState(pid, { enrolled: false, until: 0 });
  return a;
}
export const unlockRecipes = (pid: string, code: string) => send(pid, 'owner_totp_unlock', code);
export const confirmSetup = (pid: string, code: string) => send(pid, 'owner_totp_confirm_setup', code);
/** hidden on this screen at once, whatever the internet does */
export async function lockRecipes(pid: string): Promise<void> {
  asked++; unsent.add(pid); setLockState(pid, { enrolled: true, until: 0 });
  const { error } = await supabase().rpc('owner_totp_lock'); if (!error) unsent.delete(pid);
}
export async function beginSetup(): Promise<{ secret: string; otpauth_uri: string } | string> {
  const { data, error } = await supabase().rpc('owner_totp_begin_setup');
  if (error) return error.message.includes('ALREADY_ENROLLED') ? 'ALREADY_ENROLLED' : 'NO_SERVER';
  return data as { secret: string; otpauth_uri: string };
}

export const leftText = (until: number, now = Date.now()) => { const m = Math.max(0, Math.ceil(Math.min(until - now, VALID_MS) / 60_000));   /* a screen's clock may be up to 30 s old: never "6h 1m" */ return `${Math.floor(m / 60)}h ${m % 60}m left`; };
export function codeError(a: CodeAnswer): string {
  if (a.error === 'BAD_CODE') return `That code is not right. ${a.attempts_left} ${a.attempts_left === 1 ? 'try' : 'tries'} left.`;
  if (a.error === 'LOCKED') return `Too many wrong codes. Try again in ${Math.ceil((a.retry_seconds ?? 900) / 60)} minutes.`;
  if (a.error === 'CODE_USED') return 'That code was already used. Wait for the next one.';
  if (a.error === 'NOT_ENROLLED') return 'The Authenticator was reset. Close this and set it up again.';
  return 'No internet: the server could not be reached. Try again.';
}
/** the gases that are the recipe (H2 is not): their alert pills, drift cards and drift charts go with the lock */
export const SEALED_GASES = ['ch4', 'n2', 'co2', 'ar', 'o2'] as const;
/** the gases of a hand-written reading: the recipe, so not for a locked Owner */
export const GAS_KEYS = ['ch4', 'n2', 'o2', 'ar'] as const;
export function withoutGases<T extends object>(rows: T[]): T[] {
  return rows.map((r) => { const c = { ...r } as Record<string, unknown>; for (const k of GAS_KEYS) delete c[k]; return c as T; });
}
