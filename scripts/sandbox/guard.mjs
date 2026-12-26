// The safety guard of the sandbox reset (docs/sandbox.md): it DROPS a whole database, so it runs only against the one
// sandbox database, by exact host name. Tested in tests/sandboxGuard.test.ts.
import fs from 'node:fs';
export const config = JSON.parse(fs.readFileSync(new URL('./config.json', import.meta.url), 'utf8'));

/** Returns the parsed address, or throws. `localTest` (the flag --local-test) allows a throwaway Postgres on this machine. */
export function checkDbUrl(url, { localTest = false } = {}) {
  if (!url) throw new Error('STOP: SANDBOX_DATABASE_URL is not set');
  let u;
  try { u = new URL(url); } catch { throw new Error('STOP: SANDBOX_DATABASE_URL is not a postgres:// address'); }
  const host = u.hostname.toLowerCase();
  if (!/^postgres(ql)?:$/.test(u.protocol)) throw new Error('STOP: SANDBOX_DATABASE_URL is not a postgres:// address');
  // `?host=` / `?hostaddr=` in the address would send `pg` somewhere else than the host that was checked
  if ([...u.searchParams.keys()].some((k) => /^(host|hostaddr|port)$/i.test(k))) throw new Error('STOP: no host/port parameters in SANDBOX_DATABASE_URL');
  if (config.liveDbEndpoints.some((e) => url.toLowerCase().includes(e))) throw new Error('STOP: this is the LIVE database. Nothing was changed.');
  if (localTest && ['localhost', '127.0.0.1'].includes(host)) return u;
  if (host !== config.dbHost) throw new Error(`STOP: ${host} is not the sandbox database (${config.dbHost}; use the address with pooling OFF). Nothing was changed.`);
  return u;
}

export function checkSupabaseUrl(url) {
  if (url.includes(config.liveSupabaseRef) || url !== config.supabaseUrl) throw new Error('STOP: only the staging sign-in project may be used by the sandbox');
}
