// Same-origin Neon Data API (owner 21-12-2026): see src/lib/dbProxy.ts. Mirrors api/sb (login) for the data API.
import { DB_REQ_HEADERS, DB_RES_HEADERS, dbUpstream, pickHeaders } from '@/lib/dbProxy';

async function pass(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const base = process.env.NEXT_PUBLIC_DATA_API_URL;
  if (!base) return Response.json({ error: 'Data API not configured' }, { status: 500 });
  const url = dbUpstream(base, (await params).path ?? [], new URL(req.url).search);
  if (!url) return Response.json({ error: 'Not found' }, { status: 404 });
  const headers = pickHeaders(req.headers, DB_REQ_HEADERS);
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.arrayBuffer();
  const res = await fetch(url, { method: req.method, headers, body, redirect: 'manual' });
  const out = pickHeaders(res.headers, DB_RES_HEADERS, new Headers({ 'Cache-Control': 'no-store' }));
  return new Response(req.method === 'HEAD' ? null : await res.arrayBuffer(), { status: res.status, headers: out });
}

export const dynamic = 'force-dynamic';
export { pass as GET, pass as HEAD, pass as POST, pass as PUT, pass as PATCH, pass as DELETE };
