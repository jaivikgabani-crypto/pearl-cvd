// Login through our own address (owner 14-12-2026): some Indian internet providers block *.supabase.co, so phones on
// those networks could not sign in or renew their login ("Failed to fetch", then signed out). The phone now talks to
// pearllgd.com/api/sb/auth/v1/…, and this route passes the request on to Supabase. Only the login API (auth/v1).
const UPSTREAM = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const PASS = ['apikey', 'authorization', 'content-type', 'accept', 'x-client-info', 'x-supabase-api-version'];

async function pass(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const path = (await params).path ?? [];
  if (path[0] !== 'auth' || path[1] !== 'v1' || path.some((p) => p === '..' || p.includes('/')))
    return Response.json({ error: 'Not found' }, { status: 404 });
  const url = `${UPSTREAM}/${path.map(encodeURIComponent).join('/')}${new URL(req.url).search}`;
  const headers = new Headers();
  for (const h of PASS) { const v = req.headers.get(h); if (v) headers.set(h, v); }
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.arrayBuffer();
  const res = await fetch(url, { method: req.method, headers, body, redirect: 'manual' });
  const out = new Headers({ 'Cache-Control': 'no-store' });
  for (const h of ['content-type', 'x-supabase-api-version']) { const v = res.headers.get(h); if (v) out.set(h, v); }
  return new Response(await res.arrayBuffer(), { status: res.status, headers: out });
}

export const dynamic = 'force-dynamic';
export { pass as GET, pass as POST, pass as PUT, pass as DELETE };
