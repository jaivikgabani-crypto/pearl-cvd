'use client';
// One server answer that a screen draws from memory, then from the phone storage, then fresh from the server (owner 23-12-2026: "it can be
// faster"). For the small read-only parts of Today and Stock; the floor, laser and polish boards have their own copies with the outbox on top.
import { useEffect, useState } from 'react';
import { kvSaveSoon, memGet, memLoad, memSet } from './db';

type Ask = () => PromiseLike<{ data: unknown; error: { message: string } | null }>;
export async function refreshAnswer(key: string, ask: Ask): Promise<string | null> {
  const { data, error } = await ask();
  if (error) return error.message;
  if (data != null) { memSet(key, data); kvSaveSoon({ [key]: data }); }
  return null;
}
/** ready before its screen is opened; asks the server only when this phone has no copy at all */
export async function warmAnswer(key: string, ask: Ask): Promise<void> {
  if (await memLoad(key) === undefined && navigator.onLine) await refreshAnswer(key, ask);
}
/** `ask` is read once per key */
export function useAnswer<T>(key: string, ask: Ask): { data: T | null; err: string } {
  const [s, setS] = useState<{ data: T | null; err: string }>(() => ({ data: memGet<T>(key) ?? null, err: '' }));
  useEffect(() => {
    let live = true; let done = false;
    const show = (err = '') => { if (live) setS({ data: memGet<T>(key) ?? null, err }); };
    void memLoad(key).then(() => { if (!done) show(); }).catch(() => {});
    void refreshAnswer(key, ask).then((e) => { done = true; show(e ?? ''); }, () => {});
    return () => { live = false; };
  }, [key]);   // eslint-disable-line react-hooks/exhaustive-deps -- see above
  return s;
}
