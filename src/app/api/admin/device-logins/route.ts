// The sign-in id (user name / mobile) of each device, for the admin's Devices list. Server only (service key),
// after checking with the caller's own token + person session that the caller is an admin. Passwords are never read.
import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { loginShown } from '@/lib/login';

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL!, ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

export async function GET(req: Request) {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  const personSession = req.headers.get('x-person-session');
  if (!token || !personSession) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  const asCaller = createClient(URL_, ANON, { global: { headers: { Authorization: `Bearer ${token}`, 'x-person-session': personSession } }, auth: { persistSession: false } });
  const { data: who, error: whoErr } = await asCaller.rpc('whoami');
  if (whoErr || (who as { person?: { role: string } } | null)?.person?.role !== 'admin') return NextResponse.json({ error: 'Admin only' }, { status: 403 });
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!service) return NextResponse.json({ error: 'Server is missing SUPABASE_SERVICE_ROLE_KEY' }, { status: 500 });
  const admin = createClient(URL_, service, { auth: { persistSession: false } });
  const { data: devs, error } = await admin.from('devices').select('id, auth_user_id').is('deleted_at', null);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  // all sign-in accounts in a few pages (one call per 1000), not one call per device
  const email = new Map<string, string | undefined>();
  for (let page = 1; page < 50; page++) {
    const { data, error: e } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (e) return NextResponse.json({ error: e.message }, { status: 400 });
    data.users.forEach((u) => email.set(u.id, u.email));
    if (data.users.length < 1000) break;
  }
  const out: Record<string, string | null> = {};
  (devs ?? []).forEach((d) => { out[d.id] = d.auth_user_id ? loginShown(email.get(d.auth_user_id)) : null; });
  return NextResponse.json({ logins: out });
}
