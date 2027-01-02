'use client';
// Browser Supabase client. Every request carries the acting person's session id in `x-person-session`,
// which the database uses (current_person_id) for roles, RLS and audit.
import { createClient, processLock, type SupabaseClient } from '@supabase/supabase-js';
import { dataChanged, isWrite } from './changed';
import { DATA_API_URL, routeDataToNeon } from './dataApi';

let personSessionId: string | null = null;
export const setPersonSessionHeader = (id: string | null) => { personSessionId = id; };

export const AUTH_KEY = 'pearl-device-auth';
/** Signed in on this phone? Read from storage without any network call (the token may be renewed later in the background). */
export function hasStoredSession(): boolean {
  try { const v = JSON.parse(localStorage.getItem(AUTH_KEY) ?? 'null') as { refresh_token?: string } | null; return !!v?.refresh_token; } catch { return false; }
}

const withPersonSession: typeof fetch = (input, init = {}) => {
  const headers = new Headers(init.headers);
  if (personSessionId) headers.set('x-person-session', personSessionId);
  const answer = fetch(input, { cache: 'no-store', ...init, headers });
  // a save that reached the server: what is on screen is read again (02-01-2027)
  if (isWrite(input, init.method)) void answer.then((r) => { if (r.ok) dataChanged(); }, () => {});
  return answer;
};

let client: SupabaseClient | null = null;
export function supabase(): SupabaseClient {
  if (client) return client;
  // on Cloudflare (data on Neon) sign-in goes through our own address: some internet providers block *.supabase.co (owner 14-12-2026)
  const url = DATA_API_URL && typeof window !== 'undefined' ? `${window.location.origin}/api/sb` : process.env.NEXT_PUBLIC_SUPABASE_URL!;
  client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    // processLock: an in-tab lock. The default browser lock (navigator.locks) can wait ~10 s in iPhone Safari before the app opens (owner 05-12-2026).
    auth: { persistSession: true, autoRefreshToken: true, storageKey: AUTH_KEY, lock: processLock },
    global: { fetch: withPersonSession },
  });
  routeDataToNeon(client, withPersonSession);   // data on Neon when NEXT_PUBLIC_DATA_API_URL is set (owner 13-12-2026)
  return client;
}
