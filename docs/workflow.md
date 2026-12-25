# Daily workflow: change → live in minutes (owner 14-12-2026)

Stack: code on GitHub `main` → Cloudflare Workers Builds (one build at a time, ~1.5 min) → app.pearllgd.com.
Data on Neon (sleeps after 5 min idle, no keep-alive), photos on R2, login on Supabase (via app.pearllgd.com/api/sb).

## Rules
1. **One change, one branch, one ship.** Branch from fresh `main`; keep the tree clean (no stray files, no half-done migrations).
2. **Database first, then code.** A change that needs a new table/function: write `supabase/migrations/NNNN_name.sql`
   (next free number, `create or replace` / `if not exists` so it can run again), test it locally, then
   GitHub → Actions → **Apply migrations to Neon** → Run with *dry run* ticked (must list exactly your file) → Run again
   without it. Only then ship the code (`MIGRATED=1`). Never change the live database by hand without adding the file.
3. **Never retry blindly.** Every tool here stops at the first error and prints it with its exit code. Read it, fix the
   cause, then run once more. Don't push again while a build is still running.
4. **Docs/logs/tests/migrations alone don't rebuild the app** (Cloudflare watch paths), so they ship instantly.
5. **Branches don't build** (owner 15-12-2026), so `main` never waits in a queue (~2 min push → live). For a test copy
   of a branch, add or change the file `.cf-preview` in a commit (`date > .cf-preview`) and push: Cloudflare builds it at
   `https://<branch-with-dashes>-pearl-cvd.pearllgd.workers.dev`. Phones pick up a new live version within a minute.
6. The Cloudflare deploy command is `npm run cf:release` (data Worker, then app; one-time setup: `docs/cloudflare-setup.md` section 5).
   "Is it live?": `bash scripts/ship.sh --verify`, or open https://app.pearllgd.com/api/version (the commit id). Don't wait on timers.

## Commands
| Step | Command | Pass looks like |
|---|---|---|
| Preflight (changes nothing) | `bash scripts/ship.sh --check` | `OK: preflight passed` |
| Pending migrations | Actions → Apply migrations to Neon (dry run) · or `DATABASE_URL=… node scripts/db_apply.mjs --dry-run` | `N files, N applied, 0 pending` after applying |
| Ship (merge + push + wait ≤ 8 min + verify) | `bash scripts/ship.sh` | `OK: Cloudflare build … succeeded` |
| Verify the live app only | `bash scripts/ship.sh --verify` | build id = `git rev-parse origin/main` |

## 30-second live check
- https://app.pearllgd.com/api/version → `{"build":"<commit>"}` equals the commit you shipped.
- Cloudflare → Workers & Pages → pearl-cvd → **Deployments**: latest = your commit, status Success.
- Phone: open app.pearllgd.com, sign in, open one machine, open one photo.
- Database: Neon → SQL editor → `select name from _migrations order by name desc limit 3;` shows your migration.

## When something fails (exit codes of ship.sh)
| Code | Meaning | Do |
|---|---|---|
| 3 | uncommitted files | commit or `git stash`, run again |
| 4 | branch behind main | `git rebase origin/main`, fix conflicts, test, run again |
| 5 | new migration not applied | apply it (rule 2), then `MIGRATED=1 bash scripts/ship.sh` |
| 6 | Cloudflare build failed | read the printed log; the live app is unchanged. Fix and ship, or `git revert <sha> && git push origin HEAD:main` |
| 7 | build skipped (newer push) | `bash scripts/ship.sh --verify` |
| 8 | no result within 8 min | check the Deployments page; wait for it to end before pushing again |
| db_apply `FAILED <file>` | SQL error | nothing of that file was kept; fix the file, dry-run, apply again |
| Roll back the app | Cloudflare → pearl-cvd → Deployments → previous → **Rollback** (instant), or `npx wrangler rollback` |

## Costs stay flat
Neon: scale-to-zero (300 s), 0.25–1 CU, no keep-alive pings; the app talks to Neon over its HTTP Data API, so there is
no connection pool to tune (Hyperdrive would not help). R2: photos are cached on the phone for a day and signed links
are reused for 50 min. Cloudflare: free plan; builds skipped for non-app pushes. App size: 2.9 of 3 MB (watch it).
