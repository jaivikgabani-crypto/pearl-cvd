'use client';
// Laser and polish work that is being typed is kept on the server (owner 27-12-2026, 0179 work_drafts): it can be finished on another phone or
// after a break. Every save names the version it was made from, so two phones never overwrite each other: the second one is asked which to keep.
// No PIN. What could not be sent yet is also kept on this phone.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from './session';
import { supabase } from './supabase';

export type DraftState = 'loading' | 'clean' | 'unsaved' | 'saving' | 'saved' | 'offline' | 'conflict' | 'closed';
type Obj = object;
export interface Reply<T> { ok?: boolean; version: number; data: T | null; by: string | null; mine: boolean | null; at: string | null }
export interface Backup<T> { pid: string; base: number; at: number; v: T }
/** what to open with: this phone's unsent work, or the server's. `ask`: both changed, the person chooses */
export function openWith<T>(server: Reply<T>, local: Backup<T> | null): 'server' | 'local' | 'ask' {
  if (!local || JSON.stringify(local.v) === JSON.stringify(server.data)) return 'server';
  return local.base === server.version || server.data == null ? 'local' : 'ask';   // sent or cleared meanwhile: nothing to lose there
}
export const clock = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const DEBOUNCE = 1500, KEEP_MS = 7 * 86_400_000;
// one copy per person (01-01-2027): on a shared phone the next person opening the same job used to wipe the last one's unsent work
const lkey = (kind: string, ref: string, pid: string) => `pearl-work:${pid}:${kind}:${ref}`;
/** a copy kept under the old shared key moves to its owner's key */
export function adoptOld(kind: string, ref: string, pid: string) {
  try { const old = `pearl-work:${kind}:${ref}`; const raw = localStorage.getItem(old); if (!raw || (JSON.parse(raw) as { pid?: string }).pid !== pid) return;
    if (!localStorage.getItem(lkey(kind, ref, pid))) localStorage.setItem(lkey(kind, ref, pid), raw); localStorage.removeItem(old); } catch { /* storage blocked or broken: nothing to move */ }
}
const readLocal = <T,>(k: string, pid: string): Backup<T> | null => { try { const d = JSON.parse(localStorage.getItem(k) ?? 'null') as Backup<T> | null; return d && d.pid === pid && Date.now() - d.at < KEEP_MS ? d : null; } catch { return null; } };
const writeLocal = (k: string, v: unknown) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked: the server copy still works */ } };

export interface ServerDraft<T> { v: T; set: (next: T | ((p: T) => T)) => void; state: DraftState; at: string | null; by: string | null; /** the other version, while the person has to choose */ other: { by: string | null; at: string | null } | null;
  save: () => Promise<void>; useTheirs: () => void; keepMine: () => void; /** the work was sent: the server emptied the draft; `next` = what stays open */ sent: (next?: T | null) => void }

export function useServerDraft<T extends Obj>(kind: 'laser' | 'polish', ref: string, initial: T): ServerDraft<T> {
  const { person } = useSession(); const pid = person?.personId ?? ''; const k = lkey(kind, ref, pid);
  const [first] = useState(() => { adoptOld(kind, ref, pid); return readLocal<T>(k, pid); });
  const [v, setV] = useState<T>(() => (first ? { ...initial, ...first.v } : initial)); const [state, setState] = useState<DraftState>('loading');
  const [meta, setMeta] = useState<{ at: string | null; by: string | null }>({ at: null, by: null }); const [other, setOther] = useState<Reply<T> | null>(null);
  const cur = useRef(v); const base = useRef(first?.base ?? 0); const dirty = useRef(!!first); const busy = useRef<Promise<void> | null>(null); const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined); const off = useRef(false); const stop = useRef(false); const known = useRef(false);
  const [start] = useState(initial);

  const show = useCallback((r: Reply<T>) => { base.current = r.version; const n = { ...start, ...(r.data ?? {}) } as T; cur.current = n; setV(n); dirty.current = false; writeLocal(k, null); setMeta({ at: r.data ? r.at : null, by: r.mine ? null : r.by }); setOther(null); stop.current = false; setState('clean'); }, [k, start]);
  const conflict = useCallback((r: Reply<T>) => { stop.current = true; setOther(r); setState('conflict'); }, []);

  const redo = useRef<(again?: boolean) => Promise<void>>(async () => {});   // push, for its own next try
  const push = useCallback(async (again = true): Promise<void> => {
    clearTimeout(timer.current); if (busy.current) { await busy.current; }
    if (!dirty.current || stop.current || off.current || !known.current) return;
    if (!navigator.onLine) { setState('offline'); return; }
    const sending = cur.current;
    const job = (async () => {
      setState('saving');
      const { data, error } = await supabase().rpc('work_draft_save', { p_kind: kind, p_ref: ref, p_base: base.current, p_data: sending });
      if (off.current) return;
      if (error) { if (/JOB_CLOSED/.test(error.message)) { stop.current = true; setState('closed'); } else setState('offline'); return; }
      const r = data as Reply<T>;
      if (!r.ok) { if (r.data == null && again) { base.current = r.version; busy.current = null; return redo.current(false); } return conflict(r); }   // emptied by a part that was sent: go on from there
      base.current = r.version; setMeta({ at: r.at, by: null });
      if (cur.current === sending) { dirty.current = false; writeLocal(k, null); setState('saved'); } else { writeLocal(k, { pid, base: base.current, at: Date.now(), v: cur.current }); setState('unsaved'); timer.current = setTimeout(() => void redo.current(), DEBOUNCE); }
    })();
    busy.current = job; try { await job; } finally { if (busy.current === job) busy.current = null; }
  }, [kind, ref, k, pid, conflict]);
  useEffect(() => { redo.current = push; }, [push]);

  const read = useCallback(async () => {
    if (!navigator.onLine) { if (!known.current) setState(dirty.current ? 'offline' : 'clean'); return; }
    if (busy.current || stop.current || off.current) return;
    const { data, error } = await supabase().rpc('work_draft_get', { p_kind: kind, p_ref: ref });
    if (off.current || busy.current) return;
    if (error) { if (/JOB_CLOSED/.test(error.message)) { stop.current = true; setState('closed'); } else if (!known.current) setState('offline'); return; }
    const r = data as Reply<T>; const opened = known.current; known.current = true;
    const how = openWith(r, dirty.current ? { pid, base: base.current, at: 0, v: cur.current } : null);
    if (how === 'ask') conflict(r);
    else if (how === 'local') { base.current = r.version; void push(); }
    else if (!opened || r.version !== base.current) show(r);
  }, [kind, ref, pid, push, show, conflict]);

  useEffect(() => {
    off.current = false; void read();
    const wake = () => { if (document.visibilityState === 'hidden') { if (dirty.current) void push(); } else if (!known.current || !dirty.current) void read(); else void push(); };
    const every = setInterval(() => { if (document.visibilityState === 'visible') wake(); }, 45_000);
    // leaving a box writes at once, not after the pause
    const blur = () => { if (dirty.current) { clearTimeout(timer.current); timer.current = setTimeout(() => void push(), 250); } };
    document.addEventListener('visibilitychange', wake); window.addEventListener('online', wake); document.addEventListener('focusout', blur);
    return () => { clearInterval(every); document.removeEventListener('visibilitychange', wake); window.removeEventListener('online', wake); document.removeEventListener('focusout', blur); clearTimeout(timer.current); void push(); };
  }, [read, push]);

  const set = useCallback((next: T | ((p: T) => T)) => {
    const n = typeof next === 'function' ? (next as (p: T) => T)(cur.current) : next; cur.current = n; setV(n); dirty.current = true;
    writeLocal(k, { pid, base: base.current, at: Date.now(), v: n });
    if (!stop.current) { setState((s) => (s === 'loading' || s === 'saving' ? s : 'unsaved')); clearTimeout(timer.current); timer.current = setTimeout(() => void push(), DEBOUNCE); }
  }, [k, pid, push]);
  const sent = useCallback((next?: T | null) => {
    clearTimeout(timer.current); writeLocal(k, null); dirty.current = false;
    if (!next) { off.current = true; return; }
    base.current += 1; stop.current = false; setOther(null); set(next);   // the server counts the emptying as a version; when it does not fit, push() finds the empty draft and goes on from it
  }, [k, set]);
  return { v, set, state, at: meta.at, by: meta.by, other: other && { by: other.by, at: other.at }, save: () => push(), useTheirs: () => { if (other) show(other); },
    keepMine: () => { if (!other) return; base.current = other.version; stop.current = false; setOther(null); dirty.current = true; void push(); }, sent };
}
