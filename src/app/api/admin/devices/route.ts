// Creates a device sign-in account + devices row. Runs on the server with the service key,
// and only after checking (with the caller's own token + person session) that the caller is an admin.
import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { LOGIN_DOMAIN, loginEmail, loginProblem } from '@/lib/login';
import { callerClient, DATA_API_URL } from '@/lib/dataApi';

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL!;

export async function POST(req: Request) {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  const personSession = req.headers.get('x-person-session');
  if (!token || !personSession) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const asCaller = callerClient(token, { 'x-person-session': personSession });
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
  // the devices row: on Neon as the admin's own session (its rules let admins add and change devices); sign-in accounts stay on Supabase
  const db = DATA_API_URL ? asCaller : admin;
  const { data: u, error: uErr } = await admin.auth.admin.createUser({ email: loginEmail(login), password: body.password, email_confirm: true });
  if (uErr || !u.user) return NextResponse.json({ error: /already/i.test(uErr?.message ?? '') ? 'This user name or mobile is already used by another device.' : uErr?.message ?? 'Could not create account' }, { status: 400 });
  const { data: dev, error: dErr } = await db.from('devices')
    .insert({ auth_user_id: u.user.id, site_id: body.site_id, label: body.label, kind: body.kind ?? 'phone', created_by: me.person.id, updated_by: me.person.id })
    .select('id, label').single();
  if (dErr) { await admin.auth.admin.deleteUser(u.user.id); return NextResponse.json({ error: dErr.message }, { status: 400 }); }
  // what the device is for (owner 09-12-2026): set by the admin's own session, so the same rules as "Set up" apply
  const { error: cErr } = await asCaller.rpc('device_configure', { p: { device_id: dev.id, area: body.setup?.area, mode: body.setup?.mode, person_id: body.setup?.person_id ?? null, roles: body.setup?.roles ?? [] } });
  if (cErr) { await (DATA_API_URL ? db.from('devices').update({ active: false, deleted_at: new Date().toISOString() }) : admin.from('devices').delete()).eq('id', dev.id); await admin.auth.admin.deleteUser(u.user.id); return NextResponse.json({ error: cErr.message }, { status: 400 }); }
  return NextResponse.json({ ok: true, device: dev });
}

// Switch a device off / on, or remove it (owner 10-12-2026 "how can I delete devices"). Admin only, from the admin's own session.
// The server already refuses a switched-off or removed device on every call (current_device() needs active and not deleted);
// the sign-in account is also blocked so the phone cannot get a new key. Remove also frees its user name. History stays.
export async function PATCH(req: Request) {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  const personSession = req.headers.get('x-person-session');
  if (!token || !personSession) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  const asCaller = callerClient(token, { 'x-person-session': personSession });
  const { data: who, error: whoErr } = await asCaller.rpc('whoami');
  const me = who as { person?: { id: string; role: string } } | null;
  if (whoErr || me?.person?.role !== 'admin') return NextResponse.json({ error: 'Admin only' }, { status: 403 });
  const body = await req.json().catch(() => null) as { device_id?: string; action?: 'off' | 'on' | 'remove' } | null;
  if (!body?.device_id || !['off', 'on', 'remove'].includes(body.action ?? '')) return NextResponse.json({ error: 'Device and action needed' }, { status: 400 });
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!service) return NextResponse.json({ error: 'Server is missing SUPABASE_SERVICE_ROLE_KEY' }, { status: 500 });
  const admin = createClient(URL_, service, { auth: { persistSession: false } });
  // the devices row: on Neon as the admin's own session (its rules let admins add and change devices); sign-in accounts stay on Supabase
  const db = DATA_API_URL ? asCaller : admin;
  const { data: dev } = await db.from('devices').select('id, label, auth_user_id, active').eq('id', body.device_id).is('deleted_at', null).maybeSingle();
  if (!dev) return NextResponse.json({ error: 'Device not found' }, { status: 404 });
  const { data: caller } = await admin.auth.getUser(token);
  if (body.action !== 'on' && caller.user?.id && caller.user.id === dev.auth_user_id)
    return NextResponse.json({ error: 'This is the device you are using now. Do it from another device.' }, { status: 400 });
  const stamp = { updated_by: me.person.id, updated_at: new Date().toISOString() };
  const patch = body.action === 'on' ? { active: true, ...stamp } : body.action === 'off' ? { active: false, ...stamp } : { active: false, deleted_at: new Date().toISOString(), ...stamp };
  const { error: uErr } = await db.from('devices').update(patch).eq('id', dev.id);
  if (uErr) return NextResponse.json({ error: uErr.message }, { status: 400 });
  if (dev.auth_user_id) {
    const acc = body.action === 'on' ? { ban_duration: 'none' }
      : body.action === 'off' ? { ban_duration: '876000h' }
      : { ban_duration: '876000h', email: `removed-${dev.id}@${LOGIN_DOMAIN}` };   // frees the user name for a new device
    const { error: aErr } = await admin.auth.admin.updateUserById(dev.auth_user_id, acc);
    if (aErr) return NextResponse.json({ error: `Device ${body.action === 'on' ? 'switched on' : 'blocked'}, but its sign-in account was not updated: ${aErr.message}` }, { status: 500 });
  }
  return NextResponse.json({ ok: true, device: { id: dev.id, label: dev.label } });
}
