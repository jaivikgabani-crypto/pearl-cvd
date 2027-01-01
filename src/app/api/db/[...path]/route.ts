// Same-origin Neon Data API (owner 21-12-2026): see src/lib/dbProxy.ts. Mirrors api/sb (login) for the data API.
// Live, pearllgd.com/api/db/* is answered by its own Worker next to Neon (workers/db, owner 22-12-2026); this route answers
// locally, on test copies, and on the live site if that Worker's route is ever removed.
import { forwardDb } from '@/lib/dbProxy';

async function pass(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const base = process.env.NEXT_PUBLIC_DATA_API_URL;
  if (!base) return Response.json({ error: 'Data API not configured' }, { status: 500 });
  // forwardDb reads the question (capped) and streams the answer
  return forwardDb(req, base, (await params).path ?? []);
}

export const dynamic = 'force-dynamic';
export { pass as GET, pass as HEAD, pass as POST, pass as PUT, pass as PATCH, pass as DELETE };
