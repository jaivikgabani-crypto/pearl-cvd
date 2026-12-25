// pearl-cvd-db: answers /api/db/* of app.pearllgd.com (and pearllgd.com) only (owner 22-12-2026). It runs next to Neon in Singapore (wrangler.jsonc: placement),
// so the several round trips of one call happen there and the phone waits for one. The rest of the app stays close to the phones.
import { forwardDb } from '../../src/lib/dbProxy';

const PREFIX = '/api/db/';
const worker = {
  async fetch(req: Request, env: { NEXT_PUBLIC_DATA_API_URL?: string }): Promise<Response> {
    const { pathname } = new URL(req.url);
    // for scripts/ship.sh: is this Worker the one answering? Never asks Neon (it may sleep).
    if (pathname === `${PREFIX}ping`) return Response.json({ worker: 'pearl-cvd-db' }, { headers: { 'Cache-Control': 'no-store' } });
    if (!env.NEXT_PUBLIC_DATA_API_URL) return Response.json({ error: 'Data API not configured' }, { status: 500 });
    let path: string[];
    try { path = pathname.startsWith(PREFIX) ? pathname.slice(PREFIX.length).split('/').map(decodeURIComponent) : []; } catch { path = []; }
    return forwardDb(req, env.NEXT_PUBLIC_DATA_API_URL, path);
  },
};
export default worker;
