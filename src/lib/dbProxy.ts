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

/** the Data API is only ever read and written with these */
export const DB_METHODS = ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE'];
/** the biggest question we pass on: saves carry no photos (those go to storage), so this is far above any real one */
export const DB_MAX_BODY = 5 * 1024 * 1024;
/** how long Neon gets to start answering */
export const DB_TIMEOUT_MS = 45_000;
const FRESH = 'no-store, no-cache, must-revalidate';
const NO_STORE = { 'Cache-Control': FRESH };
const refuse = (status: number, message: string, code: string, headers: Record<string, string> = {}) => Response.json({ message, code }, { status, headers: { ...NO_STORE, ...headers } });

/** the body read whole, or null when it is over the limit (whatever Content-Length says) */
export async function readCapped(body: BodyInit | null | undefined, max = DB_MAX_BODY): Promise<ArrayBuffer | null> {
  if (body == null) return new ArrayBuffer(0);
  const reader = new Response(body).body!.getReader(); const parts: Uint8Array[] = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    n += value.byteLength; if (n > max) { void reader.cancel(); return null; }
    parts.push(value);
  }
  const all = new Uint8Array(n); let at = 0; for (const p of parts) { all.set(p, at); at += p.byteLength; }
  return all.buffer;
}

/** Pass one request on to the Neon Data API and hand the answer back as it arrives (never held in memory: floor_snapshot is ~1 MB).
 *  Used by the Worker next to Neon (workers/db) and by the app's own api/db route (local, test copies, fallback). */
export async function forwardDb(req: Request, base: string, path: string[], body: BodyInit | null | undefined = req.body): Promise<Response> {
  const url = dbUpstream(base, path, new URL(req.url).search);
  if (!url) return Response.json({ error: 'Not found' }, { status: 404 });
  if (!DB_METHODS.includes(req.method)) return refuse(405, 'Method not allowed', 'METHOD_NOT_ALLOWED', { Allow: DB_METHODS.join(', ') });
  const bare = req.method === 'GET' || req.method === 'HEAD';
  let sent: ArrayBuffer | undefined;
  if (!bare) {
    const whole = Number(req.headers.get('content-length') || 0) > DB_MAX_BODY ? null : await readCapped(body);
    if (!whole) return refuse(413, 'Too much was sent in one go', 'BODY_TOO_LARGE');
    sent = whole;
  }
  let res: Response;
  const stop = new AbortController(); const timer = setTimeout(() => stop.abort(), DB_TIMEOUT_MS);   // only until the answer starts: it then streams
  try {
    res = await fetch(url, { method: req.method, headers: pickHeaders(req.headers, DB_REQ_HEADERS), body: sent, redirect: 'manual', signal: stop.signal });
  } catch {
    return stop.signal.aborted ? refuse(504, 'The database took too long to answer. Check what was saved before trying again.', 'UPSTREAM_TIMEOUT')
      : refuse(502, 'The database could not be reached', 'UPSTREAM_UNREACHABLE');
  } finally { clearTimeout(timer); }
  return new Response(req.method === 'HEAD' ? null : res.body, { status: res.status, headers: pickHeaders(res.headers, DB_RES_HEADERS, new Headers({ 'Cache-Control': FRESH })) });
}
