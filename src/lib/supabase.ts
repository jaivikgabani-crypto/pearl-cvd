'use client';
// Browser Supabase client. Every request carries the acting person's session id in `x-person-session`,
// which the database uses (current_person_id) for roles, RLS and audit.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let personSessionId: string | null = null;
export const setPersonSessionHeader = (id: string | null) => { personSessionId = id; };

let client: SupabaseClient | null = null;
export function supabase(): SupabaseClient {
  if (client) return client;
  client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: 'pearl-device-auth' },
    global: {
      fetch: (input, init = {}) => {
        const headers = new Headers(init.headers);
        if (personSessionId) headers.set('x-person-session', personSessionId);
        return fetch(input, { ...init, headers });
      },
    },
  });
  return client;
}
