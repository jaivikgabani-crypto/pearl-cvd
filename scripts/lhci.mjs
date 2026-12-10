// Runs Lighthouse CI (mobile, 390x844) with Playwright's Chromium; results land in .loop/lighthouse/ (JSON + HTML).
// Usage: npm run build && npm run lhci     (CI does the same). Exit code is non-zero when a budget fails.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromePath = process.env.CHROME_PATH;
if (!chromePath) { try { chromePath = require('playwright').chromium.executablePath(); } catch { chromePath = require('@playwright/test').chromium.executablePath(); } }
const r = spawnSync('npx', ['lhci', 'autorun', `--collect.chromePath=${chromePath}`], { stdio: 'inherit', env: { ...process.env, CHROME_PATH: chromePath } });
process.exit(r.status ?? 1);
