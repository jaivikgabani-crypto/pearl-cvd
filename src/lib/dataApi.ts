// Where the app's data lives (owner 13-12-2026: the database moves to Neon; Supabase keeps only the login until a new
// login is built). NEXT_PUBLIC_DATA_API_URL unset: everything on Supabase, as before. Set to the Neon Data API address
// without "/rest/v1" (…neon.tech/neondb): every table and database function goes to Neon with the same Supabase login
// token, which Neon checks against Supabase's public keys. Sign-in, sign-out and token renewal stay on Supabase.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const DATA_API_URL = process.env.NEXT_PUBLIC_DATA_API_URL || '';
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!, ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

/** Server routes: the database as the signed-in caller (`token` = their login token), with any extra headers. */
export function callerClient(token: string, headers: Record<string, string> = {}): SupabaseClient {
  return DATA_API_URL
    ? createClient(DATA_API_URL, ANON, { accessToken: async () => token, global: { headers } })
    : createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: `Bearer ${token}`, ...headers } }, auth: { persistSession: false } });
}

/** Browser: send the login client's table and function calls to Neon (no-op while the data is on Supabase). */
export function routeDataToNeon(login: SupabaseClient, fetchFn: typeof fetch) {
  if (!DATA_API_URL) return;
  // phones call our own address (api/db → Neon, owner 21-12-2026): *.apirest…neon.tech fails on some Indian 5G networks / iOS Safari
  const url = typeof window !== 'undefined' ? `${window.location.origin}/api/db` : DATA_API_URL;
  const data = createClient(url, ANON, {
    accessToken: async () => (await login.auth.getSession()).data.session?.access_token ?? null,
    global: { fetch: fetchFn },
  });
  login.from = data.from.bind(data) as SupabaseClient['from'];
  login.rpc = data.rpc.bind(data) as SupabaseClient['rpc'];
  login.schema = data.schema.bind(data) as SupabaseClient['schema'];
}
