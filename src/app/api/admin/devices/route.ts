// Creates a device sign-in account + devices row. Runs on the server with the service key,
// and only after checking (with the caller's own token + person session) that the caller is an admin.
import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { loginEmail, loginProblem } from '@/lib/login';

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL!, ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

export async function POST(req: Request) {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  const personSession = req.headers.get('x-person-session');
  if (!token || !personSession) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const asCaller = createClient(URL_, ANON, { global: { headers: { Authorization: `Bearer ${token}`, 'x-person-session': personSession } }, auth: { persistSession: false } });
  const { data: who, error: whoErr } = await asCaller.rpc('whoami');
  const me = who as { person?: { id: string; role: string } } | null;
  if (whoErr || me?.person?.role !== 'admin') return NextResponse.json({ error: 'Admin only' }, { status: 403 });

  const body = await req.json().catch(() => null) as { label?: string; site_id?: string; kind?: string; login?: string; email?: string; password?: string; setup?: { area?: string; mode?: string; person_id?: string | null; roles?: string[] } } | null;
  // a user name or mobile number (owner 09-12-2026: no email needed); an email still works for older setups
  const login = (body?.login ?? body?.email ?? '').trim();
  if (!body?.label || !body.site_id || !login || !body.password || body.password.length < 8)
    return NextResponse.json({ error: 'Label, site, user name or mobile, and a password of at least 8 characters are needed' }, { status: 400 });
  const bad = loginProblem(login); if (bad) return NextResponse.json({ error: bad }, { status: 400 });

  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!service) return NextResponse.json({ error: 'Server is missing SUPABASE_SERVICE_ROLE_KEY' }, { status: 500 });
  const admin = createClient(URL_, service, { auth: { persistSession: false } });
  const { data: u, error: uErr } = await admin.auth.admin.createUser({ email: loginEmail(login), password: body.password, email_confirm: true });
  if (uErr || !u.user) return NextResponse.json({ error: /already/i.test(uErr?.message ?? '') ? 'This user name or mobile is already used by another device.' : uErr?.message ?? 'Could not create account' }, { status: 400 });
  const { data: dev, error: dErr } = await admin.from('devices')
    .insert({ auth_user_id: u.user.id, site_id: body.site_id, label: body.label, kind: body.kind ?? 'phone', created_by: me.person.id, updated_by: me.person.id })
    .select('id, label').single();
  if (dErr) { await admin.auth.admin.deleteUser(u.user.id); return NextResponse.json({ error: dErr.message }, { status: 400 }); }
  // what the device is for (owner 09-12-2026): set by the admin's own session, so the same rules as "Set up" apply
  const { error: cErr } = await asCaller.rpc('device_configure', { p: { device_id: dev.id, area: body.setup?.area, mode: body.setup?.mode, person_id: body.setup?.person_id ?? null, roles: body.setup?.roles ?? [] } });
  if (cErr) { await admin.from('devices').delete().eq('id', dev.id); await admin.auth.admin.deleteUser(u.user.id); return NextResponse.json({ error: cErr.message }, { status: 400 }); }
  return NextResponse.json({ ok: true, device: dev });
}
