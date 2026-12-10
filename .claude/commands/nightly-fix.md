---
description: Fix the top 3 new Sentry issues in one PR (loop/bugfix-<date>)
argument-hint: "[--dry-run]"
---
Nightly bug-fix run. Follow CLAUDE.md (efficiency + safety rules). If `$ARGUMENTS` contains `--dry-run`: do steps 1–3 and the report only; no edits, branch, PR or state change (still append one log line marked `dry-run`).

1. Read `.loop/state.json` (`lastSentryCheck`). Run `node scripts/sentry-issues.mjs` (defaults: since lastSentryCheck, top 3 by users affected). If it fails (missing env, network), log it and stop.
2. Drop issues already listed in `.loop/skipped.md`. Keep at most 3.
3. For each issue: locate the code from its in-app `frames` + `docs/codemap.md` (grep the file/function; read only the lines around the frame). Use a cheap subagent (Explore, haiku) only if the frames don't point at app code.
4. `git switch -c loop/bugfix-$(date +%F)` from an up-to-date `main`. Per issue: write a failing test first (vitest in `tests/` for logic, or a Playwright case in the mapped `e2e/` spec for UI), apply the minimal fix, run `npm run test:affected`. Two failed attempts → revert that item, add a line to `.loop/skipped.md` (date | nightly-fix | Sentry shortId | reason), move on.
5. If ≥1 fix passes: run `npm run typecheck && npm run lint && npm test && npm run test:e2e` once, push, open ONE PR titled `loop: bugfix <date>` whose body lists each fix with its Sentry link, root cause (1 line) and test. Never merge.
6. Add one line to `docs/codemap.md` for anything learned. Set `lastSentryCheck` to the script's `checkedAt` and `lastSha` to `origin/main` HEAD in `.loop/state.json`; commit state on the PR branch (or on `main`-based branch `loop/state-<date>` if no PR).
7. Append one line to `.loop/log.md`. Report in ≤5 lines: issues seen, fixed, skipped, PR link.
