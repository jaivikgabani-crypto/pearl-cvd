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

/** Pass one request on to the Neon Data API and hand the answer back as it arrives (never held in memory: floor_snapshot is ~1 MB).
 *  Used by the Worker next to Neon (workers/db) and by the app's own api/db route (local, test copies, fallback). */
export async function forwardDb(req: Request, base: string, path: string[], body: BodyInit | null | undefined = req.body): Promise<Response> {
  const url = dbUpstream(base, path, new URL(req.url).search);
  if (!url) return Response.json({ error: 'Not found' }, { status: 404 });
  const bare = req.method === 'GET' || req.method === 'HEAD';
  let res: Response;
  try {
    res = await fetch(url, { method: req.method, headers: pickHeaders(req.headers, DB_REQ_HEADERS), body: bare ? undefined : body, redirect: 'manual',
      ...(!bare && body instanceof ReadableStream ? { duplex: 'half' } : {}) } as RequestInit);
  } catch { return Response.json({ message: 'The database could not be reached', code: 'UPSTREAM_UNREACHABLE' }, { status: 502, headers: { 'Cache-Control': 'no-store' } }); }
  return new Response(req.method === 'HEAD' ? null : res.body, { status: res.status, headers: pickHeaders(res.headers, DB_RES_HEADERS, new Headers({ 'Cache-Control': 'no-store' })) });
}
