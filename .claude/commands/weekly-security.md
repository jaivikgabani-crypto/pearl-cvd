---
description: Weekly security pass over Dependabot, CodeQL and Supabase security advisors (loop/security-<date>)
---
Weekly security run. Follow CLAUDE.md (efficiency + safety rules).

1. `bash scripts/security-alerts.sh` (open Dependabot + CodeQL alerts) and `bash scripts/supabase-advisors.sh`; read the `security` lints in `.loop/advisors.json` (rls_disabled_in_public first, then policy/function search_path/security definer issues).
2. Sort: critical/high first. Classify each as SAFE (patch/minor bump with a fix version, a CodeQL fix local to one function, enabling RLS on a table with an obviously correct policy, `set search_path` on a function) or RISKY (major bump, behaviour change, RLS on a table used by sync/offline flows without a clear policy, anything needing prod data).
3. `git switch -c loop/security-$(date +%F)` from `main`. Fix at most 3 SAFE items, minimal diffs; SQL goes in a NEW migration file (never applied to prod). Run `npm run test:affected` (+ `npm run test:db` only if staging DB env is set). 2 failed attempts → `.loop/skipped.md`.
4. Full suite once, then ONE PR `loop: security <date>`: fixed items with alert links; a "Not changed (risky/breaking)" list with the reason for each. Never merge. Dependabot's own grouped PR covers routine bumps; don't duplicate it.
5. Append to `.loop/log.md`; update `lastSha`. Report in ≤5 lines.
