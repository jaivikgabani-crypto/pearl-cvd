---
description: Weekly perf pass, fix the 2 worst items from Lighthouse + Supabase advisors (loop/perf-<date>)
---
Weekly speed run. Follow CLAUDE.md (efficiency + safety rules).

1. `npm run build && npm run lhci` (results in `.loop/lighthouse/*.report.json`), then `bash scripts/supabase-advisors.sh` (staging → `.loop/advisors.json`). Read only the summary fields: category scores, LCP/TBT/CLS, `largest-contentful-paint-element`, `unused-javascript`, `total-byte-weight`, and the advisors' `performance` lints (unindexed_foreign_keys, slow queries, multiple_permissive_policies…).
2. Rank by impact and pick the 2 worst items (slowest query / missing index, largest bundle or LCP problem). Ignore items already in `.loop/skipped.md`.
3. `git switch -c loop/perf-$(date +%F)` from `main`. Fix each minimally: an index or query change goes in a NEW migration file in `supabase/migrations/` (never applied to prod by you; never run `db:apply` against prod); UI fixes = lazy import, image size, smaller payload. Run `npm run test:affected`. 2 failed attempts → `.loop/skipped.md`.
4. Re-run the same measurement and open ONE PR `loop: perf <date>` with a before/after table (metric | before | after) per item. Full suite once before opening. Never merge.
5. Add a codemap line if you learned something. Append to `.loop/log.md`; update `lastSha` in `.loop/state.json`. Report in ≤5 lines.
