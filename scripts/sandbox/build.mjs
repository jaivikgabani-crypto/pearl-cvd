// Cloudflare build command of the sandbox Worker: `npm run cf:build:sandbox`. The addresses come from config.json, never
// from the dashboard, so the sandbox cannot be built against anything live. Only the staging anon key is a build variable.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const c = JSON.parse(fs.readFileSync(new URL('./config.json', import.meta.url), 'utf8'));
if (!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
  console.error('STOP: add the build variable NEXT_PUBLIC_SUPABASE_ANON_KEY (staging project, anon/public key). See docs/sandbox.md.');
  process.exit(2);
}
const env = { ...process.env, NEXT_PUBLIC_SANDBOX: '1', NEXT_PUBLIC_DATA_API_URL: c.dataApiUrl, NEXT_PUBLIC_SUPABASE_URL: c.supabaseUrl,
  NEXT_PUBLIC_SENTRY_DSN: '', SENTRY_DSN: '', SENTRY_AUTH_TOKEN: '', NEXT_PUBLIC_SENTRY_ENV: 'sandbox' };
for (const [cmd, args] of [['npx', ['opennextjs-cloudflare', 'build', '--config', 'wrangler.sandbox.jsonc']], ['node', ['scripts/cf_patch.mjs']]]) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', env });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
