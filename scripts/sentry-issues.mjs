// Unresolved Sentry issues seen since a timestamp, sorted by users affected; compact JSON for the nightly loop.
// Usage: node scripts/sentry-issues.mjs [sinceISO] [limit]   (default since = .loop/state.json lastSentryCheck, limit 3)
// Env: SENTRY_AUTH_TOKEN (read-only scopes: event:read, project:read), SENTRY_ORG, SENTRY_PROJECT, SENTRY_HOST (default us.sentry.io)
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
// Behind an HTTPS proxy (cloud sessions inject the token there), Node's fetch needs NODE_USE_ENV_PROXY=1; re-run with it.
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
if (proxy && !process.env.NODE_USE_ENV_PROXY) {
  const [maj, min] = process.versions.node.split('.').map(Number);
  if (maj < 22 || (maj === 22 && min < 21)) { console.error(`behind a proxy this needs Node >=22.21 (NODE_USE_ENV_PROXY); have ${process.version}`); process.exit(2); }
  process.exit(spawnSync(process.execPath, process.argv.slice(1), { stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1' } }).status ?? 1);
}
const { SENTRY_AUTH_TOKEN: token, SENTRY_ORG: org, SENTRY_PROJECT: project, SENTRY_HOST: host = 'us.sentry.io' } = process.env;
if (!token || !org || !project) { console.error('set SENTRY_AUTH_TOKEN, SENTRY_ORG, SENTRY_PROJECT'); process.exit(2); }
const since = process.argv[2] ?? JSON.parse(fs.readFileSync('.loop/state.json', 'utf8')).lastSentryCheck;
const limit = Number(process.argv[3] ?? 3);
const api = async (path) => { const r = await fetch(`https://${host}/api/0${path}`, { headers: { Authorization: `Bearer ${token}` } }); if (!r.ok) throw new Error(`${r.status} ${path}`); return r.json(); };
const q = encodeURIComponent(`is:unresolved lastSeen:>${since}`);
const issues = await api(`/projects/${org}/${project}/issues/?query=${q}&sort=user&limit=${limit}`);
const out = [];
for (const i of issues) {
  const ev = await api(`/organizations/${org}/issues/${i.id}/events/latest/`).catch(() => null);
  const frames = (ev?.entries ?? []).filter((e) => e.type === 'exception').flatMap((e) => e.data.values ?? [])
    .flatMap((v) => (v.stacktrace?.frames ?? []).filter((f) => f.inApp).slice(-5).reverse()
      .map((f) => `${f.filename ?? f.module}:${f.lineNo ?? '?'} ${f.function ?? ''}`.trim()));
  out.push({ id: i.id, shortId: i.shortId, title: i.title, culprit: i.culprit, users: i.userCount, events: Number(i.count),
             firstSeen: i.firstSeen, lastSeen: i.lastSeen, release: ev?.release?.version ?? null, url: i.permalink, frames });
}
console.log(JSON.stringify({ since, checkedAt: new Date().toISOString(), issues: out }, null, 2));
