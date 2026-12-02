// POST /api/machine/alarms — alarms from the reactor (log agent / V-BOX). Header X-Machine-Key. Body: {reactor, alarms:[{ts, code, message, cleared_at?}]}
import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

export async function POST(req: Request) {
  const key = req.headers.get('x-machine-key');
  if (!key) return NextResponse.json({ error: 'X-Machine-Key header missing' }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || !Array.isArray((body as { alarms?: unknown }).alarms)) return NextResponse.json({ error: 'Body must be {reactor, alarms:[…]}' }, { status: 400 });
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { data, error } = await db.rpc('machine_alarms', { p_key: key, p: body });
  if (error) return NextResponse.json({ error: error.message }, { status: /KEY/.test(error.message) ? 403 : 400 });
  return NextResponse.json(data);
}
