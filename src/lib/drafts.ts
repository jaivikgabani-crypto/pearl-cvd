'use client';
// Form drafts (owner 16-12-2026, online-only saves): a long form (Make a batch, End cycle, laser / polish, purchase…) keeps what was
// typed on this phone while it is filled in, so a reload, a locked phone or a Wi-Fi drop loses nothing. Restored automatically;
// the form shows "Unsaved draft restored · Discard". Cleared when the server confirms the save (act's `draft` option) or on Discard.
// Photos are kept by id (their files stay in the phone's photo store). Stored in localStorage, read before the first render.
import { type Dispatch, type SetStateAction, useCallback, useEffect, useState } from 'react';

const PREFIX = 'pearl-draft:';
export const DRAFT_DEBOUNCE_MS = 500;
export const DRAFT_MAX_AGE_MS = 24 * 3_600_000;   // an older draft is not offered any more
type Stored = { at: number; v: Record<string, unknown> };

// A draft belongs to who typed it (01-01-2027, shared phones): the session says who that is, so the next person never gets a half-filled form.
let owner = '';
export function setDraftOwner(pid: string | null) { owner = pid ?? ''; }
const own = (key: string) => (owner ? `${owner}:${key}` : key);

const store = (): Storage | null => { try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; } };
export function readDraft(name: string, now = Date.now()): Record<string, unknown> | null {
  const key = own(name);
  try {
    const raw = store()?.getItem(PREFIX + key); if (!raw) return null;
    const d = JSON.parse(raw) as Stored;
    if (!d?.v || now - d.at > DRAFT_MAX_AGE_MS) { store()?.removeItem(PREFIX + key); return null; }
    return d.v;
  } catch { return null; }
}

// per key: the changed fields (only what differs from the form's starting value is kept), a write timer and the fields' resetters
const mem = new Map<string, { v: Record<string, unknown>; t?: ReturnType<typeof setTimeout> }>();
const resetters = new Map<string, Set<() => void>>();
const entry = (name: string) => { const key = own(name); let e = mem.get(key); if (!e) { e = { v: { ...(readDraft(name) ?? {}) } }; mem.set(key, e); } return e; };
const flushNow = (key: string) => {
  const e = mem.get(key); if (!e) return; clearTimeout(e.t); e.t = undefined;
  try { if (Object.keys(e.v).length) store()?.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), v: e.v } satisfies Stored)); else store()?.removeItem(PREFIX + key); }
  catch { /* storage full or blocked: the form still works */ }
};
/** set (or, back at its starting value, drop) one field; written after DRAFT_DEBOUNCE_MS */
export function putDraftField(key: string, field: string, value: unknown, initial: unknown) {
  const e = entry(key); const full = own(key);
  if (JSON.stringify(value) === JSON.stringify(initial)) delete e.v[field]; else e.v[field] = value;
  clearTimeout(e.t); e.t = setTimeout(() => flushNow(full), DRAFT_DEBOUNCE_MS);
}
/** forget the draft (saved, or Discard). reset: put the form's fields back to their starting values too */
export function clearDraft(key: string, reset = false) {
  const full = own(key); const e = mem.get(full); if (e) clearTimeout(e.t);
  mem.set(full, { v: {} }); try { store()?.removeItem(PREFIX + full); } catch { /* */ }
  if (reset) resetters.get(key)?.forEach((f) => f());
  window.dispatchEvent(new CustomEvent('pearl-draft', { detail: key }));
}
export const hasDraft = (key: string) => !!readDraft(key) && Object.keys(readDraft(key) ?? {}).length > 0;

/** useState that is kept in the form's draft. key null = no draft (e.g. the form is not ready yet). */
export function useDraftState<T>(key: string | null, field: string, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const [full] = useState(() => (key ? own(key) : ''));   // who it was typed by, also when the screen closes after a sign-out
  const [init] = useState<T>(() => (typeof initial === 'function' ? (initial as () => T)() : initial));   // the form's starting value
  const [v, setV] = useState<T>(() => { const d = key ? entry(key).v : null; return d && field in d ? (d[field] as T) : init; });
  const set: Dispatch<SetStateAction<T>> = useCallback((next) => {
    setV((prev) => { const val = typeof next === 'function' ? (next as (p: T) => T)(prev) : next; if (key) putDraftField(key, field, val, init); return val; });
  }, [key, field, init]);
  useEffect(() => {
    if (!key) return;
    const reset = () => setV(init);
    let s = resetters.get(key); if (!s) resetters.set(key, (s = new Set())); s.add(reset);
    return () => { s!.delete(reset); flushNow(full); };   // leaving the screen: write at once
  }, [key, init, full]);
  return [v, set];
}

/** for the "Unsaved draft restored · Discard" bar: was a draft restored when the form opened? */
export function useDraftBar(key: string | null) {
  const [restored, setRestored] = useState(() => !!key && hasDraft(key));
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent<string>).detail === key) setRestored(false); };
    window.addEventListener('pearl-draft', on); return () => window.removeEventListener('pearl-draft', on);
  }, [key]);
  return { restored, discard: () => { if (key) clearDraft(key, true); setRestored(false); } };
}
