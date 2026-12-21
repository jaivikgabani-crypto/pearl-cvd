// Data through our own address (owner 21-12-2026): iPhones on some Indian 5G networks fail to reach *.apirest…neon.tech
// ("TypeError: Load failed", "Could not load the stock"), as with *.supabase.co for the login (api/sb). The phone now calls
// pearllgd.com/api/db/rest/v1/…, and api/db/[...path] passes it on to the Neon Data API. Only the data API (rest/v1).
export const DB_REQ_HEADERS = ['apikey', 'authorization', 'content-type', 'accept', 'accept-profile', 'content-profile', 'prefer', 'range', 'range-unit', 'x-client-info', 'x-person-session'];
export const DB_RES_HEADERS = ['content-type', 'content-range', 'preference-applied', 'content-profile'];

/** the upstream address for /api/db/<path>?<search>, or null when the path is not rest/v1/… (or tries to climb out) */
export function dbUpstream(base: string, path: string[], search: string): string | null {
  if (path[0] !== 'rest' || path[1] !== 'v1' || path.some((p) => !p || p === '..' || p === '.' || p.includes('/'))) return null;
  return `${base.replace(/\/+$/, '')}/${path.map(encodeURIComponent).join('/')}${search}`;
}

export function pickHeaders(from: Headers, names: string[], into = new Headers()): Headers {
  for (const h of names) { const v = from.get(h); if (v) into.set(h, v); }
  return into;
}
