'use client';
// One server answer that a screen draws from memory, then from the phone storage, then fresh from the server (owner 23-12-2026: "it can be
// faster", then "check the whole app"). For the read-only lists and reports; the floor, laser and polish boards have their own copies with the outbox on top.
import { useCallback, useEffect, useState } from 'react';
import { useDataVersion } from './changed';
import { kvSaveSoon, memDrop, memGet, memLoad, memSet } from './db';

type Ask = () => PromiseLike<{ data: unknown; error: { message: string } | null }>;
// answers of one item (a batch, a machine's history): in memory only, the last 60, so neither the memory nor the phone storage grows without end
const loose: string[] = [];
export function memItem(key: string, data: unknown) {
  memSet(key, data); const i = loose.indexOf(key); if (i >= 0) loose.splice(i, 1);
  loose.push(key); if (loose.length > 60) memDrop(loose.shift()!);
}
export async function refreshAnswer(key: string, ask: Ask, store = true): Promise<string | null> {
  const { data, error } = await ask();
  if (error) return error.message;
  if (data != null) { if (store) { memSet(key, data); kvSaveSoon({ [key]: data }); } else memItem(key, data); }
  return null;
}
/** ready before its screen is opened; asks the server only when this phone has no copy at all */
export async function warmAnswer(key: string, ask: Ask): Promise<void> {
  if (await memLoad(key) === undefined && navigator.onLine) await refreshAnswer(key, ask);
}
/** `ask` is read once per key; key null = not asked (offline, section closed). store false = memory only (one item, a rare period).
 *  A list only some may read has the person's id in its key: phones are shared. */
export function useAnswer<T>(key: string | null, ask: Ask, store = true): { data: T | null; err: string } {
  const [s, setS] = useState<{ key: string | null; data: T | null; err: string }>({ key: null, data: null, err: '' });
  const version = useDataVersion();   // a save, or coming back to the app: ask again, the copy stays on screen meanwhile
  useEffect(() => {
    if (!key) return;
    let live = true; let done = false;
    const show = (err = '') => { if (live) setS({ key, data: memGet<T>(key) ?? null, err }); };
    if (store) void memLoad(key).then(() => { if (!done) show(); }).catch(() => {});
    void refreshAnswer(key, ask, store).then((e) => { done = true; show(e ?? ''); }, () => {});
    return () => { live = false; };
  }, [key, version]);   // eslint-disable-line react-hooks/exhaustive-deps -- see above
  return s.key === key ? s : { data: (key && memGet<T>(key)) || null, err: '' };   // another key (a new period): its own copy, never the last one's
}

/** the same, for a list that is read again after a save on the screen itself: reload() */
export function useReload<T>(key: string | null, ask: Ask): { data: T | null; err: string; reload: () => Promise<void> } {
  const [data, setData] = useState<T | null>(() => (key && memGet<T>(key)) || null); const [err, setErr] = useState('');
  const reload = useCallback(async () => { if (!key) return; const e = await refreshAnswer(key, ask); setErr(e ?? ''); if (!e) setData(memGet<T>(key) ?? null); }, [key]);   // eslint-disable-line react-hooks/exhaustive-deps -- ask is read once per key
  const version = useDataVersion();
  useEffect(() => { if (!key) return; let live = true; void memLoad<T>(key).then((c) => { if (live && c) setData((d) => d ?? c); }).catch(() => {}); void reload(); return () => { live = false; }; }, [key, reload, version]);
  return { data, err, reload };
}
