// The two device logins of the sandbox, on the STAGING sign-in project (never the live one: guard.mjs).
import { config, checkSupabaseUrl } from './guard.mjs';

/** @returns {Promise<{floor: string, office: string}>} the sign-in user ids */
export async function deviceLogins(serviceKey, password) {
  checkSupabaseUrl(config.supabaseUrl);
  if (password.length < 10) throw new Error('STOP: SANDBOX_DEVICE_PASSWORD needs at least 10 characters');
  const api = async (method, route, body) => {
    const r = await fetch(`${config.supabaseUrl}/auth/v1/admin/${route}`, { method, headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`staging sign-in ${method} ${route.split('?')[0]}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
    return r.json();
  };
  const users = [];
  for (let page = 1; page <= 20; page++) {
    const { users: u } = await api('GET', `users?page=${page}&per_page=200`);
    users.push(...u);
    if (u.length < 200) break;
  }
  const out = {};
  for (const name of ['floor', 'office']) {
    const email = `${name}@pearl-cvd.local`;   // src/lib/login.ts: what the app sends for the user name
    const have = users.find((u) => u.email === email);
    const u = have ? await api('PUT', `users/${have.id}`, { password }) : await api('POST', 'users', { email, password, email_confirm: true });
    out[name] = u.id;
  }
  return out;
}
