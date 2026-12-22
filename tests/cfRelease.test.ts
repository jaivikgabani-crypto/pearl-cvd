// scripts/cf_release.sh as Cloudflare's build machine runs it: the data Worker must never be deployed under the app's name (22-12-2026).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';

it('the build machine\'s forced Worker name reaches the app only, not the data Worker', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-release-'));
  fs.writeFileSync(path.join(dir, 'npx'), '#!/bin/sh\necho "$1 $2 $4 name=${WRANGLER_CI_OVERRIDE_NAME:-config} tag=${WRANGLER_CI_MATCH_TAG:-none}"\n', { mode: 0o755 });
  const out = execFileSync('bash', ['scripts/cf_release.sh'], { encoding: 'utf8',
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, NEXT_PUBLIC_DATA_API_URL: 'https://db.example', WRANGLER_CI_OVERRIDE_NAME: 'pearl-cvd', WRANGLER_CI_MATCH_TAG: 't' } });
  fs.rmSync(dir, { recursive: true });
  expect(out.trim().split('\n')).toEqual(['wrangler deploy workers/db/wrangler.jsonc name=config tag=none', 'opennextjs-cloudflare deploy  name=pearl-cvd tag=t']);
});
