// Run only the tests related to changed files.
//   unit: `vitest related <changed files>` (vitest follows imports)
//   e2e:  spec map in docs/codemap.md (`- map: <path prefix> => <spec|ALL|SELF>`)
// Changed = diff vs BASE (env BASE, default origin/main, falls back to HEAD~1) + uncommitted + untracked files.
// Flags: --list (print the plan only), --unit-only, --e2e-only
import { execSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';

const args = new Set(process.argv.slice(2));
const sh = (c) => { try { return execSync(c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
const base = [process.env.BASE, 'origin/main', 'HEAD~1'].find((b) => b && sh(`git rev-parse --verify --quiet ${b}`));
const changed = [...new Set([
  ...(base ? (sh(`git diff --name-only ${base}...HEAD`) ?? sh(`git diff --name-only ${base} HEAD`) ?? '').split('\n') : []),
  ...(sh('git diff --name-only HEAD') ?? '').split('\n'),
  ...(sh('git ls-files --others --exclude-standard') ?? '').split('\n'),
].filter(Boolean))].filter((f) => fs.existsSync(f));

const map = fs.readFileSync('docs/codemap.md', 'utf8').split('\n')
  .map((l) => l.match(/^- map: (\S+) => (\S+)\s*$/)).filter(Boolean).map(([, prefix, spec]) => ({ prefix, spec }));
const allSpecs = fs.readdirSync('e2e').filter((f) => f.endsWith('.spec.ts')).map((f) => `e2e/${f}`);
const specs = new Set(); let all = false;
for (const f of changed) for (const { prefix, spec } of map) {
  if (!f.startsWith(prefix)) continue;
  if (spec === 'ALL') all = true;
  else if (spec === 'SELF') { if (f.endsWith('.spec.ts')) specs.add(f); else if (f.startsWith('e2e/')) all = true; }
  else specs.add(`e2e/${spec}.spec.ts`);
}
const e2e = all ? allSpecs : [...specs].filter((s) => fs.existsSync(s));
const unitInputs = changed.filter((f) => /\.(ts|tsx|mjs|js)$/.test(f) && (f.startsWith('src/') || f.startsWith('tests/')));
// always: it reads every screen and migration from disk, so vitest cannot see that a change concerns it (naming rule, owner 23-12-2026)
const GUARD = 'tests/peCodeGuard.test.ts'; if (!unitInputs.includes(GUARD)) unitInputs.push(GUARD);

console.log(`test:affected · base ${base ?? '(none)'} · ${changed.length} changed file(s)`);
console.log(`  unit: ${unitInputs.length ? `vitest related (${unitInputs.length} file(s))` : 'none'}`);
console.log(`  e2e:  ${e2e.length ? (all ? 'ALL specs' : e2e.join(' ')) : 'none'}`);
if (args.has('--list')) process.exit(0);

let status = 0;
const run = (cmd, a) => { const r = spawnSync(cmd, a, { stdio: 'inherit' }); if (r.status) status = r.status; };
if (!args.has('--e2e-only') && unitInputs.length) run('npx', ['vitest', 'related', '--run', '--passWithNoTests', ...unitInputs]);
if (!args.has('--unit-only') && e2e.length) run('npx', ['playwright', 'test', '--trace', 'off', ...(all ? [] : e2e)]);
process.exit(status);
