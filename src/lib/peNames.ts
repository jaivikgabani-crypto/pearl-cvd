'use client';
// Pearl Exim codes for any piece, batch or packet number (0158 piece_codes): every row asks here, one request goes out for all of them, and the
// answers stay on the phone (also offline). Until they are there, or when the server does not have 0158 yet, a name is made from the row itself.
import { useEffect, useSyncExternalStore } from 'react';
import { kvGet, kvSaveSoon } from './db';
import { peFrom, peGuess, type PeInfo, peName } from './peCode';
import { supabase } from './supabase';

export type PeHint = Parameters<typeof peGuess>[1];
const KEEP = 3000, FRESH = 120_000, CHUNK = 300;
const cache = new Map<string, { i: PeInfo | null; at: number }>(); const waiting = new Set<string>(); const subs = new Set<() => void>();
let busy: Promise<void> = Promise.resolve();
let version = 0, timer: ReturnType<typeof setTimeout> | null = null, offUntil = 0, loaded = false;
const tell = () => { version++; subs.forEach((f) => f()); };
const save = () => kvSaveSoon({ pe_codes: [...cache].filter(([, v]) => v.i).slice(-KEEP) });

async function flush() {
  timer = null; if (!waiting.size || Date.now() < offUntil || !navigator.onLine) { waiting.clear(); return; }
  const keys = [...waiting]; waiting.clear();
  for (let k = 0; k < keys.length; k += CHUNK) {
    const part = keys.slice(k, k + CHUNK); part.forEach((x) => cache.set(x, { i: cache.get(x)?.i ?? null, at: Date.now() }));   // asked: not again for 2 minutes
    const { data, error } = await supabase().rpc('piece_codes', { p_keys: part });
    if (error) { offUntil = Date.now() + 60_000; return; }   // 0158 not there yet, or no network: the rows keep their own names
    const got = (data ?? {}) as Record<string, PeInfo>;
    for (const x of part) { cache.delete(x); cache.set(x, { i: got[x] ?? null, at: Date.now() }); }
    tell();
  }
  save();
}
/** one after the other, so whoever waits for `busy` has every answer asked for before */
function run() { busy = busy.then(flush).catch(() => {}); }
function ask(keys: string[]) {
  if (typeof navigator === 'undefined') return;
  if (!loaded) { loaded = true; void kvGet<[string, { i: PeInfo; at: number }][]>('pe_codes').then((v) => { for (const [k, x] of v ?? []) if (!cache.get(k)?.i) cache.set(k, { i: x.i, at: cache.get(k)?.at ?? 0 }); tell(); }).catch(() => {}); }
  for (const k of keys) if (Date.now() - (cache.get(k)?.at ?? 0) > FRESH) waiting.add(k);
  if (waiting.size) timer ??= setTimeout(run, 20);
}

export interface PeShown { code: string; /** the DB number to show small beside it; null when the code IS that number */ serial: string | null; /** the machine it started on, when it is called by another one: always shown beside the code ("from PE26") */ from: string | null; info: PeInfo | null }
/** one number → what to show, from what is known now */
export function peShown(nr: string | null | undefined, hint?: PeHint): PeShown {
  const no = nr ?? '';
  // a batch's cycle and machine come from the board on this phone (newer than the kept answer)
  const own = peGuess(no, hint), kept = cache.get(no)?.i;
  const info = kept && own?.kind === 'batch' ? { ...kept, cycle: own.cycle ?? kept.cycle, trial: own.trial || kept.trial, now_machine: hint?.on ? (peGuess(no, { ...hint, machine: kept.machine, run: kept.run })?.now_machine ?? null) : kept.now_machine } : kept ?? own; const code = peName(info); const serial = info?.serial ?? info?.no ?? no;
  return code ? { code, serial: serial || no, from: peFrom(info), info } : { code: serial || no || '—', serial: null, from: null, info };
}
const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
/** `name(no)` → the code of every number in `nos`; the screen redraws when the server's answer is in */
export function usePeNames(nos: (string | null | undefined)[]): (no: string | null | undefined, hint?: PeHint) => PeShown {
  useSyncExternalStore(sub, () => version, () => 0);
  const key = [...new Set(nos.filter((x): x is string => !!x))].sort().join('\n');
  useEffect(() => { if (key) ask(key.split('\n')); }, [key]);
  return peShown;
}
/** for a line of text: "CH · PE04-DEC01 · C2 (CH_1062)", "CH · PE25-OCT01 · C5 (from PE26, CH_1111)" */
export const peText = (s: PeShown, serial = true) => { const t = [s.from ? `from ${s.from}` : null, serial ? s.serial : null].filter(Boolean).join(', '); return t ? `${s.code} (${t})` : s.code; };
/** wait for the names (labels print right after opening) */
export async function loadPeNames(nos: string[]): Promise<void> { ask(nos); run(); await busy; }
