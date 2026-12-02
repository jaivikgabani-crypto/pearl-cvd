// POST /api/machine/ingest — telemetry from the log agent on a reactor control PC (or the V-BOX). READ-ONLY towards the machines.
// Header X-Machine-Key: the reactor's key (Admin → Machine data). Body: {reactor, run_name, source: 'log'|'vbox', rows:[{ts, tpr270, temperature, fp, rp, p_chamber, …}]}
// ts = ISO time (UTC) or unix seconds. Repeating rows is harmless (upsert on reactor + ts). Up to 2000 rows per call (500 recommended).
import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

export async function POST(req: Request) {
  const key = req.headers.get('x-machine-key');
  if (!key) return NextResponse.json({ error: 'X-Machine-Key header missing' }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || !Array.isArray((body as { rows?: unknown }).rows)) return NextResponse.json({ error: 'Body must be {reactor, run_name, source, rows:[…]}' }, { status: 400 });
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { data, error } = await db.rpc('machine_ingest', { p_key: key, p: body });
  if (error) return NextResponse.json({ error: error.message }, { status: /KEY/.test(error.message) ? 403 : 400 });
  return NextResponse.json(data);
}
