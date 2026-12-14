// New password for a device's sign-in (owner 14-12-2026: "an option to the owner to see the password or reset it, only
// to the owner"). Passwords are stored scrambled by the login service, so they cannot be shown; the owner sets a new one.
// Only a person marked as owner, checked with the caller's own token + person session.
import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { callerClient, DATA_API_URL } from '@/lib/dataApi';

export async function POST(req: Request) {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  const personSession = req.headers.get('x-person-session');
  if (!token || !personSession) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  const asCaller = callerClient(token, { 'x-person-session': personSession });
  const { data: who, error: whoErr } = await asCaller.rpc('whoami');
  const me = who as { person?: { id: string; role: string } } | null;
  if (whoErr || me?.person?.role !== 'admin') return NextResponse.json({ error: 'Owner only' }, { status: 403 });
  const { data: p } = await asCaller.from('people').select('is_owner').eq('id', me.person.id).maybeSingle();
  if (!p?.is_owner) return NextResponse.json({ error: 'Owner only' }, { status: 403 });

  const body = await req.json().catch(() => null) as { device_id?: string; password?: string } | null;
  if (!body?.device_id || !body.password || body.password.length < 8)
    return NextResponse.json({ error: 'The password needs at least 8 characters.' }, { status: 400 });
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!service) return NextResponse.json({ error: 'Server is missing SUPABASE_SERVICE_ROLE_KEY' }, { status: 500 });
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, service, { auth: { persistSession: false } });
  const { data: dev } = await (DATA_API_URL ? asCaller : admin).from('devices').select('id, auth_user_id').eq('id', body.device_id).is('deleted_at', null).maybeSingle();
  if (!dev?.auth_user_id) return NextResponse.json({ error: 'Device not found' }, { status: 404 });
  const { error } = await admin.auth.admin.updateUserById(dev.auth_user_id, { password: body.password });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
